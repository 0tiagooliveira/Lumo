#!/usr/bin/env python3
"""Collect the public Muffato sitemap and VTEX metadata. No image files are downloaded."""
import argparse
import concurrent.futures
import csv
import gzip
import json
import re
import time
from pathlib import Path
from urllib.parse import unquote, urlencode, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree

ROOT = "https://www.supermuffato.com.br"
SEARCH = ROOT + "/api/catalog_system/pub/products/search"
BATCH_SIZE = 40
WORKERS = 5


def fetch(url):
    request = Request(url, headers={"User-Agent": "Lumo-Catalog/1.0", "Accept-Encoding": "gzip"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=15) as response:
                data = response.read(8_000_000)
                return gzip.decompress(data) if data.startswith(b"\x1f\x8b") else data
        except OSError:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def sitemap(url):
    return [entry.text for entry in ElementTree.fromstring(fetch(url)).iter()
            if entry.tag.endswith("}loc") and entry.text]


def product_sku(slug):
    match = re.search(r"-(\d{3,})(?:-\d{1,2})?/p$", slug)
    return match[1] if match else ""


def gtin(code):
    code = str(code or "")
    if len(code) not in (8, 12, 13, 14) or not code.isascii() or not code.isdecimal():
        return ""
    total = sum(int(n) * (3 if i % 2 == 0 else 1) for i, n in enumerate(reversed(code[:-1])))
    normalized = code.zfill(13) if len(code) == 12 else code
    return normalized if (10 - total % 10) % 10 == int(code[-1]) else ""


def read_batch(task):
    channel, ids = task
    params = [("fq", "productId:" + sku) for sku in ids]
    params.extend([("_from", "0"), ("_to", str(BATCH_SIZE - 1))])
    if channel:
        params.append(("sc", channel))
    try:
        products = json.loads(fetch(SEARCH + "?" + urlencode(params)))
        return [p for p in products if str(p.get("productReference")) in ids], 0
    except (OSError, ValueError, TypeError):
        return [], 1


def reduce_product(product):
    variants = product.get("items") or []
    eans = {value for item in variants if (value := gtin(item.get("ean")))}
    # A listing can represent multiple variants. Keep its name and official
    # page when the SKU alone is insufficient to choose a unique barcode.
    barcode = next(iter(eans)) if len(eans) == 1 else ""
    category = (product.get("categories") or [""])[0].strip("/")
    return (product["productName"], str(product["productReference"]), barcode,
            product.get("brand") or "", category, product.get("linkText") or "")


def collect(channels, progress, metadata):
    catalog_maps = [link for link in sitemap(ROOT + "/sitemap.xml") if "/sitemap/product-" in link]
    failures = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
        routes = list(dict.fromkeys(
            urlsplit(url).path.lstrip("/")
            for route_map in pool.map(sitemap, catalog_maps)
            for url in route_map
            if urlsplit(url).hostname == "www.supermuffato.com.br" and urlsplit(url).path.endswith("/p")
        ))
        route_skus = {sku for slug in routes if (sku := product_sku(slug))}
        for channel in channels:
            pending = sorted(sku for sku in route_skus if not metadata.get(sku, ("", "", ""))[2])
            jobs = [(channel, set(pending[i:i + BATCH_SIZE])) for i in range(0, len(pending), BATCH_SIZE)]
            for products, failed in pool.map(read_batch, jobs):
                failures += failed
                for product in products:
                    row = reduce_product(product)
                    prior = metadata.get(row[1])
                    if not prior or not prior[2]:
                        metadata[row[1]] = row
            progress(f"Canal {channel or 'padrão'} | {len(metadata)}/{len(route_skus)} SKUs com metadados")
    return routes, metadata, failures


def previous_metadata(path):
    rows = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    result = {}
    for name, sku, barcode, brand, category, slug in rows:
        if sku and sku == product_sku(slug) and (barcode or brand or category):
            # Later routes replace obsolete aliases for the same known SKU.
            result[sku] = (name, sku, gtin(barcode), brand, category, slug.removesuffix("/p"))
    return result


def write_barcodes(rows, target):
    buckets = [{} for _ in range(16)]
    for row in rows:
        barcode = row[2]
        if barcode:
            buckets[int(barcode[-4:]) % len(buckets)].setdefault(barcode, row)
    target.mkdir(parents=True, exist_ok=True)
    for index, bucket in enumerate(buckets):
        with (target / f"{index}.json").open("w", encoding="utf-8") as output:
            json.dump(bucket, output, ensure_ascii=False, separators=(",", ":"))
            output.write("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--csv", type=Path)
    parser.add_argument("--channels", nargs="+", default=["", "3", "5", "8"])
    parser.add_argument("--reuse", action="store_true", help="Reuse verified EANs and retry the missing records.")
    args = parser.parse_args()
    cache = previous_metadata(args.json) if args.reuse else {}
    routes, metadata, failures = collect(args.channels, lambda s: print(s, flush=True), cache)
    by_page = {}
    for slug in routes:
        sku = product_sku(slug)
        details = metadata.get(sku)
        if details:
            name, _, barcode, brand, category, canonical = details
            page = canonical + "/p" if canonical else slug
        else:
            label = re.sub(r"-(\d{3,})(?:-\d{1,2})?$", "", slug.removesuffix("/p"))
            name, barcode, brand, category, page = unquote(label).replace("-", " "), "", "", "", slug
        by_page.setdefault(page, [name, sku, barcode, brand, category, page])
    rows = list(by_page.values())
    if not rows:
        raise SystemExit("O sitemap não retornou produtos. A saída existente foi preservada.")
    args.json.parent.mkdir(parents=True, exist_ok=True)
    with args.json.open("w", encoding="utf-8") as output:
        json.dump(rows, output, ensure_ascii=False, separators=(",", ":"))
        output.write("\n")
    write_barcodes(rows, args.json.with_name("muffato-ean"))
    if args.csv:
        with args.csv.open("w", encoding="utf-8-sig", newline="") as output:
            writer = csv.writer(output, delimiter=";")
            writer.writerow(["Produto", "SKU Muffato", "EAN/GTIN", "Marca", "Categoria", "Página no Muffato"])
            for *fields, slug in rows:
                writer.writerow([*fields, ROOT + "/" + slug])
    print(f"{len(routes)} URLs no sitemap | {len(rows)} páginas no índice | "
          f"{sum(bool(r[2]) for r in rows)} linhas com EAN | {failures} lotes com falha")


if __name__ == "__main__":
    main()
