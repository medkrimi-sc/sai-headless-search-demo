import gzip
import json
import os
import re
import sys
from collections import defaultdict
import openpyxl

DEFAULT_XLSX = r"c:\Users\mohk\Downloads\WattsWaterTechnologies_DataExchange__2026_12_09_14_16_16_UTC.xlsx"
MAX_PRODUCTS = None  # Export all products

STRUCTURED_COLS = {
    "Part Number",
    "Category",
    "Series",
    "Model Number",
    "Brand Name",
    "UPC",
    "List Price USA Dollars",
    "New List Price Effective Date",
    "List Price New - USA Dollars",
    "Trade Item Description",
    "Short Description",
    "Marketing Description",
    "Image URL",
    "Alt Image 1 URL",
    "Alt Image 2 URL",
    "Video URL",
    "Primary Specification Sheet URL",
    "Specification Sheet 1 URL",
    "Specification Sheet 2 URL",
    "Primary Installation Instructions URL",
    "Installation Instructions 1 URL",
    "Installation Instructions 2 URL",
    "Inlet Connection Size",
    "Outlet Connection Size",
    "Country Of Origin",
    "Each Package Weight",
    "Feature 1",
    "Feature 2",
    "Feature 3",
    "Feature 4",
    "Feature 5",
    "Feature 6",
    "Feature 7",
    "Feature 8",
    "Feature 9",
}


def clean_str(val):
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s.lower() == "none" else s


def slugify(val):
    s = clean_str(val).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def build_product(row_dict, used_slugs):
    part_number = clean_str(row_dict.get("Part Number"))
    base_slug = slugify(part_number)
    if not base_slug:
        return None
    slug = base_slug
    counter = 2
    while slug in used_slugs:
        slug = f"{base_slug}-{counter}"
        counter += 1
    used_slugs.add(slug)

    category_raw = clean_str(row_dict.get("Category"))
    category_path = [c.strip() for c in category_raw.split(">") if c.strip()] if category_raw else []
    top_category = category_path[0] if category_path else "Uncategorized"
    brand = clean_str(row_dict.get("Brand Name")) or "Watts"

    features = []
    for i in range(1, 10):
        f = clean_str(row_dict.get(f"Feature {i}"))
        if f:
            features.append(f)

    alt_images = []
    for key in ["Alt Image 1 URL", "Alt Image 2 URL"]:
        u = clean_str(row_dict.get(key))
        if u and u not in alt_images:
            alt_images.append(u)

    attachment_fields = [
        ("Primary Specification Sheet URL", "Specification Sheet", "Primary Specification Sheet"),
        ("Specification Sheet 1 URL", "Specification Sheet", "Specification Sheet 1"),
        ("Specification Sheet 2 URL", "Specification Sheet", "Specification Sheet 2"),
        ("Primary Installation Instructions URL", "Installation Instructions", "Primary Installation Instructions"),
        ("Installation Instructions 1 URL", "Installation Instructions", "Installation Instructions 1"),
        ("Installation Instructions 2 URL", "Installation Instructions", "Installation Instructions 2"),
    ]
    attachments = []
    seen_urls = set()
    for col, doc_type, label in attachment_fields:
        u = clean_str(row_dict.get(col))
        if u and u not in seen_urls:
            seen_urls.add(u)
            attachments.append({
                "type": doc_type,
                "label": label,
                "url": u,
            })

    # Remaining non-empty attributes (avoid duplicating top-level fields)
    extra_attributes = {}
    for k, v in row_dict.items():
        if k in STRUCTURED_COLS:
            continue
        cs = clean_str(v)
        if cs:
            extra_attributes[k] = cs

    short_desc = clean_str(row_dict.get("Short Description"))
    trade_desc = clean_str(row_dict.get("Trade Item Description"))
    name = short_desc or trade_desc or part_number

    primary_img = clean_str(row_dict.get("Image URL"))
    if not primary_img and alt_images:
        primary_img = alt_images.pop(0)

    return {
        "slug": slug,
        "partNumber": part_number,
        "name": name,
        "title": part_number,
        "brand": brand,
        "category": category_raw or top_category,
        "topCategory": top_category,
        "categoryPath": category_path,
        "series": clean_str(row_dict.get("Series")),
        "modelNumber": clean_str(row_dict.get("Model Number")),
        "upc": clean_str(row_dict.get("UPC")),
        "listPriceUsd": clean_str(row_dict.get("List Price USA Dollars")),
        "newListPriceEffectiveDate": clean_str(row_dict.get("New List Price Effective Date")),
        "newListPriceUsd": clean_str(row_dict.get("List Price New - USA Dollars")),
        "shortDescription": short_desc,
        "tradeItemDescription": trade_desc,
        "marketingDescription": clean_str(row_dict.get("Marketing Description")),
        "features": features,
        "thumbnail": primary_img,
        "imageUrl": primary_img,
        "altImages": alt_images,
        "videoUrl": clean_str(row_dict.get("Video URL")),
        "attachments": attachments,
        "inletConnectionSize": clean_str(row_dict.get("Inlet Connection Size")),
        "outletConnectionSize": clean_str(row_dict.get("Outlet Connection Size")),
        "countryOfOrigin": clean_str(row_dict.get("Country Of Origin")),
        "eachPackageWeight": clean_str(row_dict.get("Each Package Weight")),
        "attributes": extra_attributes,
    }


def main():
    xlsx_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_XLSX
    if not os.path.exists(xlsx_path):
        print(f"File not found: {xlsx_path}", file=sys.stderr)
        sys.exit(1)

    print(f"Reading {xlsx_path} ...")
    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows_iter = ws.iter_rows(values_only=True)
    headers = [clean_str(h) for h in next(rows_iter)]

    used_slugs = set()
    products = []
    for row in rows_iter:
        if not row or not row[0]:
            continue
        row_dict = {headers[i]: row[i] for i in range(min(len(headers), len(row))) if headers[i]}
        p = build_product(row_dict, used_slugs)
        if p:
            products.append(p)
        if MAX_PRODUCTS and len(products) >= MAX_PRODUCTS:
            break

    # Prioritize products with images and PDF attachments first, then sort deterministically
    products.sort(
        key=lambda p: (
            0 if p["imageUrl"] else 1,
            0 if p["attachments"] else 1,
            -len(p["attachments"]),
            p["brand"],
            p["topCategory"],
            p["partNumber"],
        )
    )

    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
    os.makedirs(out_dir, exist_ok=True)
    gz_path = os.path.join(out_dir, "products.json.gz")
    raw_bytes = json.dumps(products, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    with gzip.open(gz_path, "wb", compresslevel=9) as f:
        f.write(raw_bytes)

    # Remove old uncompressed products.json if present so git/vercel stays lean
    old_json = os.path.join(out_dir, "products.json")
    if os.path.exists(old_json):
        os.remove(old_json)

    brands_count = len(set(p["brand"] for p in products))
    cats_count = len(set(p["topCategory"] for p in products))
    with_attachments = sum(1 for p in products if p["attachments"])
    with_images = sum(1 for p in products if p["imageUrl"])
    print(f"Wrote {len(products)} products to {gz_path} ({os.path.getsize(gz_path) / (1024*1024):.2f} MB gzipped)")
    print(f"  Brands: {brands_count}, Top Categories: {cats_count}")
    print(f"  With images: {with_images}, With attachments: {with_attachments}")


if __name__ == "__main__":
    main()
