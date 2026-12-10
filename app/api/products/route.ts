import { NextRequest, NextResponse } from 'next/server';
import { getAllAttributes, getProducts, type Product } from '@/lib/products';
import { getBaseUrl } from '@/lib/site';

function resolveOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') || (host?.includes('localhost') ? 'http' : 'https');
  if (host) return `${proto}://${host}`;
  return getBaseUrl();
}

function toSearchRecord(p: Product, origin: string) {
  const numericPrice = p.listPriceUsd ? Number(p.listPriceUsd) : null;
  const numericNewPrice = p.newListPriceUsd ? Number(p.newListPriceUsd) : null;
  return {
    id: p.partNumber || p.slug,
    slug: p.slug,
    url: `${origin}/products/${p.slug}/`,
    partNumber: p.partNumber,
    modelNumber: p.modelNumber || null,
    series: p.series || null,
    upc: p.upc || null,
    name: p.name,
    brand: p.brand,
    category: p.category,
    topCategory: p.topCategory,
    categoryPath: p.categoryPath,
    shortDescription: p.shortDescription || null,
    tradeItemDescription: p.tradeItemDescription || null,
    marketingDescription: p.marketingDescription || null,
    features: p.features,
    listPriceUsd: Number.isFinite(numericPrice) ? numericPrice : null,
    newListPriceUsd: Number.isFinite(numericNewPrice) ? numericNewPrice : null,
    newListPriceEffectiveDate: p.newListPriceEffectiveDate || null,
    inletConnectionSize: p.inletConnectionSize || null,
    outletConnectionSize: p.outletConnectionSize || null,
    countryOfOrigin: p.countryOfOrigin || null,
    eachPackageWeight: p.eachPackageWeight || null,
    imageUrl: p.imageUrl || null,
    altImages: p.altImages,
    videoUrl: p.videoUrl || null,
    attachments: p.attachments,
    attributes: getAllAttributes(p),
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const brand = searchParams.get('brand')?.trim().toLowerCase();
  const category = searchParams.get('category')?.trim().toLowerCase();
  const q = searchParams.get('q')?.trim().toLowerCase();
  const format = searchParams.get('format')?.trim().toLowerCase();
  const raw = searchParams.get('raw') === '1' || searchParams.get('raw') === 'true';

  const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);
  const limitParam = searchParams.get('limit')?.trim().toLowerCase();

  let items = getProducts();

  if (brand) {
    items = items.filter((p) => p.brand.toLowerCase() === brand);
  }
  if (category) {
    items = items.filter(
      (p) =>
        p.topCategory.toLowerCase() === category ||
        p.category.toLowerCase() === category
    );
  }
  if (q) {
    items = items.filter((p) => {
      const hay = `${p.partNumber} ${p.modelNumber} ${p.name} ${p.brand} ${p.category} ${p.marketingDescription}`.toLowerCase();
      return hay.includes(q);
    });
  }

  const total = items.length;
  const limit =
    limitParam === 'all'
      ? total
      : limitParam
        ? Math.max(1, Math.min(25000, parseInt(limitParam, 10) || 1000))
        : 1000;

  const sliced = items.slice(offset, offset + limit);
  const origin = resolveOrigin(req);
  const records = sliced.map((p) => toSearchRecord(p, origin));

  if (format === 'ndjson') {
    const body = records.map((r) => JSON.stringify(r)).join('\n');
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  }

  if (raw) {
    return NextResponse.json(records, {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  }

  return NextResponse.json(
    {
      total,
      count: records.length,
      offset,
      limit,
      records,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    }
  );
}
