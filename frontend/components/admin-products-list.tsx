"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementPager, ManagementTable } from './admin-management';
import { ProductCategories } from './admin-product-controls';
import { productRequest, productError } from '../lib/admin-products-client';
import type { Category, Product } from '../lib/admin-products-contract';
import styles from './admin-catalog-workspace.module.css';

const statuses = ['draft', 'published', 'archived'] as const;

function ProductImage({ product, compact, ur }: { product: Product; compact?: boolean; ur: boolean }) {
    const images = product.images.filter(image => image.verified_public_url);
    const image = images.find(item => item.is_primary) ?? images.sort((a, b) => a.sort_order - b.sort_order)[0];
    return <div className={`${styles.media} ${compact ? styles.thumb : ''}`}>
        {image?.verified_public_url ? <img src={image.verified_public_url} alt={compact ? '' : image.alt_text} loading="lazy" decoding="async" referrerPolicy="no-referrer"/>
            : <span>{ur ? 'تصویر دستیاب نہیں' : 'No image'}</span>}
    </div>;
}

export function ProductsList({ ur = false }: { ur?: boolean }) {
    const [items, setItems] = useState<Product[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [categoryError, setCategoryError] = useState('');
    const [categoriesLoaded, setCategoriesLoaded] = useState(false);
    const [next, setNext] = useState<string | null>(null);
    const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);
    const [view, setView] = useState<'grid' | 'table'>('grid');
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('');
    const [purpose, setPurpose] = useState('');
    const [status, setStatus] = useState('');
    const [featured, setFeatured] = useState(false);
    const query = useDeferredValue(search.trim().toLocaleLowerCase());
    const cursor = cursors.at(-1);
    const displayedCursor = useRef<string | undefined>(undefined);

    useEffect(() => {
        const controller = new AbortController();
        setBusy(true);
        setError('');
        if (cursor !== displayedCursor.current) { setNext(null); setItems([]); }
        productRequest<{ items: Product[]; next_cursor: string | null }>('/admin/products', {
            cursor, singleQr: true, limit: 20, signal: controller.signal,
        }).then(page => {
            if (controller.signal.aborted) return;
            displayedCursor.current = cursor;
            setItems(page.items.filter(product => product.commerce_model === 'single_qr'));
            setNext(page.next_cursor);
        }).catch(cause => {
            if (!controller.signal.aborted) {
                setItems([]); setNext(null); setError(productError(cause, ur));
            }
        }).finally(() => {
            if (!controller.signal.aborted) setBusy(false);
        });
        return () => controller.abort();
    }, [cursor, reload, ur]);

    useEffect(() => {
        const controller = new AbortController();
        setCategoryError('');
        productRequest<{ items: Category[] }>('/admin/catalog/categories', { signal: controller.signal })
            .then(page => { if (!controller.signal.aborted) { setCategories(page.items); setCategoriesLoaded(true); } })
            .catch(cause => { if (!controller.signal.aborted) setCategoryError(productError(cause, ur)); });
        return () => controller.abort();
    }, [reload, ur]);

    const names = new Map(categories.map(item => [item.id, item.name]));
    const labels: Record<string, string> = {
        draft: ur ? 'مسودہ' : 'Draft', published: ur ? 'شائع شدہ' : 'Published', archived: ur ? 'محفوظ' : 'Archived',
        lost: ur ? 'گمشدہ' : 'Lost', ice: ur ? 'ایمرجنسی' : 'Emergency (ICE)',
    };
    const label = (value: string) => labels[value] ?? value;
    const all = ur ? 'تمام' : 'All';
    const filtered = items.filter(product => {
        const text = [product.name, product.slug, ...product.variants.map(variant => variant.sku)].join(' ').toLocaleLowerCase();
        return text.includes(query) && (!category || product.category_id === category)
            && (!purpose || product.qr_type === purpose) && (!status || product.lifecycle_status === status)
            && (!featured || product.is_featured);
    });
    const columns = ur ? ['مصنوعہ', 'زمرہ / مقصد', 'فی کاپی قیمت', 'سائز', 'حالت', 'کارروائی']
        : ['Product', 'Category / Purpose', 'Price per copy', 'Sizes', 'Status', 'Actions'];
    const categoryName = (item: Product) => (item.category_id ? names.get(item.category_id) : undefined)
        ?? (item.category_id ? (ur ? 'زمرہ دستیاب نہیں' : 'Category unavailable') : (ur ? 'بلا زمرہ' : 'Unassigned'));
    const price = (item: Product) => item.price_per_copy === null ? (ur ? 'مقرر نہیں' : 'Not configured') : <bdi>PKR {item.price_per_copy}</bdi>;
    const sizes = (item: Product) => <bdi>{item.variants.filter(variant => variant.is_active).length}/{item.variants.length}</bdi>;
    const badges = (item: Product) => <div className={styles.actions}>
        <AdminStatusBadge label={label(item.lifecycle_status)} variant={item.lifecycle_status === 'published' ? 'success' : item.lifecycle_status === 'draft' ? 'warning' : 'neutral'}/>
        {item.is_featured && <AdminStatusBadge label={ur ? 'نمایاں' : 'Featured'} variant="info"/>}
    </div>;
    const details = (item: Product) => <Link prefetch={false} href={'/admin/products/' + item.id} className={styles.link}>{ur ? 'تفصیلات' : 'View details'}</Link>;

    return <AdminPageContainer>
        <AdminPageHeader title={ur ? 'مصنوعات' : 'Products'} description={ur ? 'سنگل QR کیٹلاگ اور تمام سائز کے لیے ایک فی کاپی قیمت۔' : 'Manage the single QR catalog and its per-copy prices.'}
            actions={<Link prefetch={false} href="/admin/products/new" className={styles.primaryLink}>{ur ? 'نئی مصنوعہ' : 'Add Product'}</Link>}/>
        <AdminCard>
            <div className={styles.toolbar}>
                <label className={styles.search}>{ur ? 'صفحے پر تلاش' : 'Search this page'}<input type="search" maxLength={160} value={search} onChange={event => setSearch(event.target.value)} placeholder={ur ? 'نام، سلگ یا SKU' : 'Name, slug or SKU'}/></label>
                <label>{ur ? 'زمرہ' : 'Category'}<select aria-label={ur ? 'زمرہ' : 'Category'} value={category} onChange={event => setCategory(event.target.value)}><option value="">{all}</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>{ur ? 'مقصد' : 'QR purpose'}<select aria-label={ur ? 'مقصد' : 'QR purpose'} value={purpose} onChange={event => setPurpose(event.target.value)}><option value="">{all}</option><option value="lost">{label('lost')}</option><option value="ice">{label('ice')}</option></select></label>
                <label>{ur ? 'حالت' : 'Status'}<select aria-label={ur ? 'حالت' : 'Status'} value={status} onChange={event => setStatus(event.target.value)}><option value="">{all}</option>{statuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
                <label>{ur ? 'نمائش' : 'Featured'}<select aria-label={ur ? 'نمائش' : 'Featured'} value={featured ? 'featured' : ''} onChange={event => setFeatured(event.target.value === 'featured')}><option value="">{all}</option><option value="featured">{ur ? 'صرف نمایاں' : 'Featured only'}</option></select></label>
            </div>
            <div className={`${styles.scope} ${styles.actions}`}>
                <AdminButton variant={view === 'grid' ? 'secondary' : 'outline'} aria-pressed={view === 'grid'} onClick={() => setView('grid')}>{ur ? 'گرڈ' : 'Grid'}</AdminButton>
                <AdminButton variant={view === 'table' ? 'secondary' : 'outline'} aria-pressed={view === 'table'} onClick={() => setView('table')}>{ur ? 'جدول' : 'Table'}</AdminButton>
                <AdminButton variant="ghost" disabled={busy} loading={busy && items.length > 0} onClick={() => setReload(count => count + 1)}>{ur ? 'تازہ کریں' : 'Refresh products'}</AdminButton>
                <span>{ur ? 'تلاش اور فلٹر موجودہ صفحے پر لاگو ہوتے ہیں۔' : 'Search and filters apply to the current page.'}</span>
            </div>
        </AdminCard>
        {busy && items.length === 0 ? <SafeReturnLoader variant="section" ur={ur} message={ur ? 'لوڈ ہو رہا ہے…' : 'Loading products…'}/>
            : error ? <p role="alert">{error}</p>
            : !filtered.length ? <AdminEmptyState ur={ur} title={ur ? 'اس صفحے پر کوئی نتیجہ نہیں' : 'No products on this page'}/>
            : view === 'grid' ? <div className={styles.grid}>{filtered.map(item => <AdminCard key={item.id} className={styles.product}>
                <ProductImage product={item} ur={ur}/>
                <div><h2 dir="auto">{item.name}</h2><p className={styles.metadata}><bdi>{item.slug}</bdi></p></div>
                {badges(item)}
                <dl className={styles.specs}>
                    <div><dt>{columns[1]}</dt><dd>{categoryName(item)} · {label(item.qr_type ?? '—')}</dd></div>
                    <div><dt>{columns[2]}</dt><dd>{price(item)}</dd></div>
                    <div><dt>{ur ? 'فعال / کل سائز' : 'Active / total sizes'}</dt><dd>{sizes(item)}</dd></div>
                </dl>
                {details(item)}
            </AdminCard>)}</div>
            : <AdminCard><ManagementTable label={ur ? 'مصنوعات' : 'Products'} columns={columns}>{filtered.map(item => <tr key={item.id} role="row">
                <td><div className={styles.actions}><ProductImage product={item} compact ur={ur}/><div><strong dir="auto">{item.name}</strong><p className={styles.metadata}><bdi>{item.slug}</bdi></p></div></div></td>
                <td>{categoryName(item)} · {label(item.qr_type ?? '—')}</td><td>{price(item)}</td>
                <td>{sizes(item)} <small>{ur ? 'فعال / کل' : 'active / total'}</small></td><td>{badges(item)}</td><td>{details(item)}</td>
            </tr>)}</ManagementTable></AdminCard>}
        <AdminCard><ManagementPager count={busy || error ? 0 : filtered.length} busy={busy} ur={ur}
            previous={cursors.length > 1 ? () => setCursors(current => current.slice(0, -1)) : undefined}
            next={!error && next ? () => setCursors(current => [...current, next]) : undefined}/></AdminCard>
        {!error && (categoryError ? <p role="alert">{categoryError}</p> : categoriesLoaded && <ProductCategories categories={categories} onChange={setCategories} ur={ur}/>)}
    </AdminPageContainer>;
}
