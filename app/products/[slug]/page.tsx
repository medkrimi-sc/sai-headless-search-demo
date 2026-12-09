import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllAttributes, getProductBySlug } from '@/lib/products';
import { getBaseUrl } from '@/lib/site';

export const revalidate = 86400;

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product) return {};
  const baseUrl = getBaseUrl();
  const url = `${baseUrl}/products/${slug}/`;
  const description =
    product.marketingDescription || product.tradeItemDescription || `${product.brand} ${product.name} (${product.partNumber})`;
  return {
    title: `${product.name} | ${product.brand} — Watts Shop`,
    description,
    openGraph: {
      title: `${product.name} | ${product.brand}`,
      description,
      url,
      images: product.imageUrl ? [{ url: product.imageUrl, alt: product.name }] : undefined,
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product) notFound();

  const allImages = [product.imageUrl, ...product.altImages].filter(Boolean);
  const attributeEntries = Object.entries(getAllAttributes(product));

  return (
    <main>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">← Catalog</Link>
        {product.categoryPath.map((seg, i) => (
          <span key={i}>
            {' / '}
            <span>{seg}</span>
          </span>
        ))}
        {' / '}
        <strong>{product.partNumber}</strong>
      </nav>

      <article className="pdp">
        <div className="pdp-top">
          <div className="pdp-media">
            {allImages.length > 0 ? (
              <>
                <div className="pdp-main-img-wrap">
                  <img src={allImages[0]} alt={product.name} className="pdp-main-img" />
                </div>
                {allImages.length > 1 && (
                  <div className="pdp-alt-imgs">
                    {allImages.slice(1).map((img, i) => (
                      <a key={i} href={img} target="_blank" rel="noreferrer">
                        <img src={img} alt={`${product.name} view ${i + 2}`} className="pdp-alt-img" />
                      </a>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="product-thumb-placeholder pdp-main-img-wrap">No Image Available</div>
            )}
            {product.videoUrl && (
              <p className="pdp-video-link">
                <a href={product.videoUrl} target="_blank" rel="noreferrer">
                  ▶ Watch Product Video
                </a>
              </p>
            )}
          </div>

          <div className="pdp-info">
            <div className="product-badges">
              <span className="badge badge-brand">{product.brand}</span>
              <span className="badge badge-cat">{product.category}</span>
            </div>
            <h1 className="pdp-title">{product.name}</h1>
            <div className="pdp-ids">
              <span>
                <strong>Part #:</strong> {product.partNumber}
              </span>
              {product.modelNumber && (
                <span>
                  <strong>Model #:</strong> {product.modelNumber}
                </span>
              )}
              {product.series && (
                <span>
                  <strong>Series:</strong> {product.series}
                </span>
              )}
              {product.upc && (
                <span>
                  <strong>UPC:</strong> {product.upc}
                </span>
              )}
            </div>

            {product.listPriceUsd && (
              <div className="pdp-price-box">
                <div className="pdp-price">
                  ${Number(product.listPriceUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                  <span className="pdp-price-label">List Price (USD)</span>
                </div>
                {product.newListPriceUsd && (
                  <div className="pdp-new-price">
                    New List Price: ${Number(product.newListPriceUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {product.newListPriceEffectiveDate ? ` (effective ${product.newListPriceEffectiveDate})` : ''}
                  </div>
                )}
              </div>
            )}

            {product.tradeItemDescription && product.tradeItemDescription !== product.name && (
              <p className="pdp-trade-desc">{product.tradeItemDescription}</p>
            )}

            {product.marketingDescription && (
              <section className="pdp-section">
                <h2>Description</h2>
                <p>{product.marketingDescription}</p>
              </section>
            )}

            {product.features.length > 0 && (
              <section className="pdp-section">
                <h2>Features</h2>
                <ul className="pdp-features">
                  {product.features.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>

        {product.attachments.length > 0 && (
          <section className="pdp-section pdp-box">
            <h2>Documents & File Attachments</h2>
            <ul className="attachment-list">
              {product.attachments.map((att, i) => (
                <li key={i} className="attachment-item">
                  <span className="badge badge-cat">{att.type}</span>
                  <a href={att.url} target="_blank" rel="noreferrer">
                    {att.label} (PDF) ↗
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="pdp-section pdp-box">
          <h2>All Product Attributes</h2>
          <table className="attr-table">
            <tbody>
              {attributeEntries.map(([key, val]) => (
                <tr key={key}>
                  <th>{key}</th>
                  <td>{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </article>
    </main>
  );
}
