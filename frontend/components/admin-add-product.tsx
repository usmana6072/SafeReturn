"use client";
import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AdminCard, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import styles from './admin-catalog-workspace.module.css';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { ProductCategories, ProductAssets, ProductVariants } from './admin-product-controls';
import { productRequest, productError, intentKeys, ProductApiError } from '../lib/admin-products-client';
import { productBody, uuid, type Product, type ProductBody, type Category } from '../lib/admin-products-contract';
import { descriptionEditorValue, sanitizeProductDescriptionHtml } from '../lib/product-description-html';
export const productInput = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-sm focus:outline-[#0A756E]';
export const productButton = 'rounded-lg bg-[#0A756E] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const blank: ProductBody = { name: '', slug: '', description: null, category_id: null, qr_type: 'lost', price_per_copy: '', max_order_copies: 100, lifecycle_status: 'draft', is_featured: false, featured_sort_order: 0 };
export function productFields(p: Product): ProductBody { return { name: p.name, slug: p.slug, description: p.description, category_id: p.category_id, qr_type: p.qr_type, price_per_copy: p.price_per_copy ?? '', max_order_copies: p.max_order_copies, lifecycle_status: p.lifecycle_status, is_featured: p.is_featured, featured_sort_order: p.featured_sort_order }; }
// Refresh merges untouched server fields while retaining explicit user changes.
export function retainEdits<T extends object>(draft: T, base: T, fresh: T): T { const result = { ...fresh }; for (const k of Object.keys(draft) as (keyof T)[])
    if (JSON.stringify(draft[k]) !== JSON.stringify(base[k]))
        result[k] = draft[k]; return result; }
export interface AddProductFormProps {
    ur?: boolean;
}
export function AddProductForm({ ur = false }: AddProductFormProps) { return <ProductEditor ur={ur} initialEdit/>; }
export function ProductEditor({ productId, initialEdit = false, ur = false }: {
    productId?: string;
    initialEdit?: boolean;
    ur?: boolean;
}) {
    const router = useRouter(), [product, setProduct] = useState<Product | null>(null), [form, setForm] = useState<ProductBody>({ ...blank }), [categories, setCategories] = useState<Category[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [editing, setEditing] = useState(!productId || initialEdit), [busy, setBusy] = useState(false), [conflict, setConflict] = useState(false), [confirm, setConfirm] = useState(false);
    const base = useRef<ProductBody>({ ...blank }), keys = useRef(intentKeys()), running = useRef(false);
    const descriptionRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setError('');
        setProduct(null);
        setNotice('');
        setConflict(false);
        (async () => { try {
            if (productId)
                uuid(productId);
            const [cats, p] = await Promise.all([productRequest<{
                    items: Category[];
                }>('/admin/catalog/categories', { signal: controller.signal }), productId ? productRequest<Product>('/admin/products/' + productId, { signal: controller.signal }) : Promise.resolve(null)]);
            if (controller.signal.aborted)
                return;
            setCategories(cats.items);
            setProduct(p);
            const next = p ? productFields(p) : { ...blank };
            base.current = next;
            setForm(next);
        }
        catch (e) {
            if (!controller.signal.aborted)
                setError(productError(e, ur));
        }
        finally {
            if (!controller.signal.aborted)
                setLoading(false);
        } })();
        return () => controller.abort();
    }, [productId, ur]);
    useEffect(() => {
        const editor = descriptionRef.current;
        if (editor && document.activeElement !== editor) editor.innerHTML = descriptionEditorValue(form.description);
    }, [form.description]);
    const field = <K extends keyof ProductBody>(key: K, value: ProductBody[K]) => setForm(old => ({ ...old, [key]: value }));
    const stickerCategory = categories.find(c => c.slug === 'qr-stickers' && c.is_active);
    async function refresh(keep = false) { if (!productId)
        return; const fresh = await productRequest<Product>('/admin/products/' + productId); setProduct(fresh); const fields = productFields(fresh); const previous = base.current; setForm(old => keep ? retainEdits(old, previous, fields) : fields); base.current = fields; }
    async function rebase() { if (running.current)
        return; running.current = true; setBusy(true); setError(''); try {
        await refresh(true);
        setConflict(false);
        setNotice(ur ? 'تازہ ریکارڈ لوڈ ہوا۔ تبدیلیوں کا جائزہ لیں۔' : 'Latest version loaded. Your edits are retained; review the fields before saving.');
    }
    catch (e) {
        setError(productError(e, ur));
    }
    finally {
        running.current = false;
        setBusy(false);
    } }
    async function save() {
        if (running.current || conflict)
            return;
        let body: ProductBody;
        try {
            body = productBody({ ...form, description: form.description ? sanitizeProductDescriptionHtml(form.description) : null }, !productId);
        }
        catch {
            setError(ur ? 'درست فیلڈز اور PKR قیمت درج کریں۔' : 'Enter valid fields and a decimal PKR price. Slug requires 2–100 lowercase letters, digits or hyphens.');
            return;
        }
        if (body.lifecycle_status === 'published' && (!stickerCategory || body.category_id !== stickerCategory.id)) {
            setError('Publishing requires the active category with category slug qr-stickers. Select it below, or create/activate it in Manage categories. Changing the product slug does not change its category.');
            setConfirm(false);
            return;
        }
        running.current = true;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const path = productId ? '/admin/products/' + productId : '/admin/products', method = productId ? 'PATCH' : 'POST';
            const saved = await productRequest<Product>(path, { method, body, version: product?.catalog_version, key: keys.current(path, method, body, product?.catalog_version) });
            // A confirmed creation always navigates to the actual backend ID; no fixture write.
            if (!productId) {
                router.push('/admin/products/' + saved.id + '?edit=true');
                return;
            }
            base.current = { ...body };
            setProduct(old => old ? { ...old, ...saved, variants: old.variants, images: old.images } : saved);
            setNotice(ur ? 'سرور نے تبدیلی محفوظ کر دی۔' : 'Product saved by the server.');
            setEditing(false);
            try {
                await refresh();
            }
            catch (e) {
                setError(productError(e, ur));
                setNotice('Saved by the server, but refreshing the record failed. Reload before making further changes.');
                setConflict(true);
            }
        }
        catch (e) {
            setError(productError(e, ur));
            if (e instanceof ProductApiError && [409, 412].includes(e.status))
                setConflict(true);
        }
        finally {
            running.current = false;
            setBusy(false);
            setConfirm(false);
        }
    }
    const changed = JSON.stringify(form) !== JSON.stringify(base.current);
    useEffect(() => { const leave = (e: BeforeUnloadEvent) => { if (changed) {
        e.preventDefault();
        e.returnValue = '';
    } }; window.addEventListener('beforeunload', leave); return () => window.removeEventListener('beforeunload', leave); }, [changed]);
    const active = product?.variants.filter(variant => variant.is_active) ?? [];
    const checks = [
        { label: ur ? 'فعال QR Stickers زمرہ' : 'Active QR Stickers category', present: !!stickerCategory && form.category_id === stickerCategory.id },
        { label: ur ? 'فعال PKR PDF سائز (15–100 ملی میٹر)' : 'Active PKR PDF sizes (15–100 mm)', present: active.length > 0 && active.every(variant => variant.fulfillment_method === 'pdf_label' && variant.currency_code === 'PKR' && Number(variant.size_mm) >= 15 && Number(variant.size_mm) <= 100) },
        { label: ur ? 'تصدیق شدہ مرکزی عوامی تصویر' : 'Verified primary public image', present: !!product?.images.some(image => image.verified_public_url && (product.commerce_model === 'legacy_pair' || image.is_primary)) },
    ];
    return <AdminPageContainer><AdminPageHeader title={productId ? (ur ? 'مصنوعہ کی تفصیلات' : 'Product Details') : (ur ? 'نئی مصنوعہ' : 'Add Product')} description={ur ? 'اصل کیٹلاگ؛ قیمت ہر سائز کے لیے یکساں ہے۔' : 'Catalog details, images, sizes and one PKR price per copy.'} actions={<Link prefetch={false} href="/admin/products" className="text-sm text-[#0A756E]">{ur ? 'مصنوعات' : 'Back to Products'}</Link>}/>
 {loading && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'لوڈ ہو رہا ہے…' : 'Loading product and categories…'}/>}{error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">{error}{loading ? null : !product && productId ? <button className="ml-3 underline" onClick={() => location.reload()}>Retry loading</button> : null}</div>}{notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
 {!loading && (!productId || product) && <><AdminCard><form onSubmit={e => { e.preventDefault(); if (product && form.lifecycle_status !== product.lifecycle_status && ['published', 'archived'].includes(form.lifecycle_status))
            setConfirm(true);
        else
            void save(); }}><fieldset disabled={busy || !editing} className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
 <div className="md:col-span-2 flex flex-wrap gap-3 items-center"><h2 className="font-semibold text-slate-900">{product?.name || (ur ? 'عمومی معلومات' : 'Product information')}</h2><AdminStatusBadge label={product?.lifecycle_status ?? 'draft'} variant={product?.lifecycle_status === 'published' ? 'success' : 'warning'}/></div>
 <label className="text-sm">{ur ? 'مصنوعہ کا نام' : 'Product name'}<input className={productInput} required maxLength={160} value={form.name} onChange={e => field('name', e.target.value)}/></label>
 <label className="text-sm">{ur ? 'سلگ' : 'Slug'}<input className={productInput} required minLength={2} maxLength={100} pattern="[a-z0-9][a-z0-9\-]+" value={form.slug} onChange={e => field('slug', e.target.value)}/></label>
 <div className="text-sm md:col-span-2"><span className="block mb-1">{ur ? 'تفصیل' : 'Description'}</span><div className="description-toolbar" role="toolbar" aria-label="Description formatting">
 {([['Bold','bold'],['Italic','italic'],['Underline','underline'],['Bulleted list','insertUnorderedList'],['Numbered list','insertOrderedList'],['Undo','undo'],['Redo','redo']] as const).map(([label, command]) => <button key={command} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { descriptionRef.current?.focus(); document.execCommand(command); if (descriptionRef.current) field('description', sanitizeProductDescriptionHtml(descriptionRef.current.innerHTML) || null); }}>{label}</button>)}
 <label>Heading<select aria-label="Description heading" defaultValue="p" onChange={e => { descriptionRef.current?.focus(); document.execCommand('formatBlock', false, e.target.value); if (descriptionRef.current) field('description', sanitizeProductDescriptionHtml(descriptionRef.current.innerHTML) || null); }}><option value="p">Paragraph</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="h4">Heading 4</option></select></label>
 <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { const href = window.prompt('Link URL (https://, http://, or mailto:)'); if (!href) return; descriptionRef.current?.focus(); document.execCommand('createLink', false, href); if (descriptionRef.current) field('description', sanitizeProductDescriptionHtml(descriptionRef.current.innerHTML) || null); }}>Link</button>
 </div><div ref={descriptionRef} aria-label={ur ? 'تفصیل' : 'Description'} role="textbox" aria-multiline="true" contentEditable={!busy && editing} suppressContentEditableWarning className="description-editor" data-placeholder="Describe the product. Select text to format it, or paste HTML source here." onPaste={e => { const source = e.clipboardData.getData('text/plain'); if (!/<\/?(?:div|p|h[1-4]|strong|b|em|i|u|ul|ol|li|br|a|blockquote)\b/i.test(source)) return; e.preventDefault(); const editor = e.currentTarget; const html = sanitizeProductDescriptionHtml(source); const selection = window.getSelection(); if (selection?.rangeCount && editor.contains(selection.anchorNode)) { const range = selection.getRangeAt(0); range.deleteContents(); range.insertNode(range.createContextualFragment(html)); } else { editor.innerHTML = html; } field('description', sanitizeProductDescriptionHtml(editor.innerHTML) || null); }} onInput={e => field('description', sanitizeProductDescriptionHtml(e.currentTarget.innerHTML) || null)} /></div>
 <h3 className={`${styles.sectionTitle} md:col-span-2`}>{ur ? 'زمرہ اور QR مقصد' : 'Category and QR purpose'}</h3>
 <div className="text-sm"><label>{ur ? 'زمرہ' : 'Category'}<select aria-label={ur ? 'زمرہ' : 'Category'} className={productInput} value={form.category_id ?? ''} onChange={e => field('category_id', e.target.value || null)}><option value="">Unassigned</option>{categories.map(c => <option key={c.id} value={c.id} disabled={!c.is_active || c.slug !== 'qr-stickers'}>{c.name} — {c.slug}{!c.is_active ? ' (inactive)' : c.slug !== 'qr-stickers' ? ' (publishing unavailable)' : ''}</option>)}</select></label>{stickerCategory ? <><p className="text-xs text-slate-500 mt-1">Only the active qr-stickers category can be published. Product slug is separate.</p>{form.category_id !== stickerCategory.id && <button type="button" className="underline mt-1" onClick={() => { field('category_id', stickerCategory.id); setError(''); }}>Use QR Stickers category</button>}</> : <p role="status" className="text-xs text-amber-800 mt-1">No active qr-stickers category is available. In Manage categories below, edit the existing qr-stickers category and check Active category, or create it if missing. Save the category, then save this product.</p>}</div>
 {product?.commerce_model === 'legacy_pair' && <p role="status" className="md:col-span-2 text-sm">This is a legacy QR-pair product. To sell an independent Lost or Emergency QR, <Link href="/admin/products/new" className="underline">create a new product</Link>. This record cannot be converted.</p>}
 <label className="text-sm">{ur ? 'QR مقصد' : 'QR type'}<select aria-label={ur ? 'QR مقصد' : 'QR type'} className={productInput} required={!productId} disabled={product?.commerce_model === 'legacy_pair' || product?.lifecycle_status === 'published' || product?.lifecycle_status === 'archived'} value={form.qr_type ?? ''} onChange={e => field('qr_type', (e.target.value || null) as ProductBody['qr_type'])}><option value="">Unspecified (legacy)</option><option value="lost">Lost</option><option value="ice">Emergency (ICE)</option></select></label>
 <h3 className={`${styles.sectionTitle} md:col-span-2`}>{ur ? 'قیمت اور دستیابی' : 'Pricing and availability'}</h3>
 <label className="text-sm">{ur ? 'فی کاپی قیمت (PKR)' : 'Price per copy (PKR)'}<input aria-label={ur ? 'فی کاپی قیمت (PKR)' : 'Price per copy (PKR)'} className={productInput} required inputMode="decimal" pattern="[0-9]{1,10}(\.[0-9]{1,2})?" value={form.price_per_copy} onChange={e => field('price_per_copy', e.target.value)}/><span className="block text-xs text-slate-500 mt-1">One price applies to every size. Historical purchases keep their original prices.</span></label>
 <label className="text-sm">{ur ? 'زیادہ سے زیادہ مشترکہ کاپیاں' : 'Maximum combined copies'}<input className={productInput} type="number" required min={1} max={100} step={1} value={form.max_order_copies} onChange={e => field('max_order_copies', e.target.valueAsNumber)}/></label>
 <label className="text-sm">{ur ? 'مصنوعہ کی حالت' : 'Product status'}<select aria-label={ur ? 'مصنوعہ کی حالت' : 'Product status'} className={productInput} disabled={!productId || product?.lifecycle_status === 'archived'} value={form.lifecycle_status} onChange={e => field('lifecycle_status', e.target.value as ProductBody['lifecycle_status'])}><option value="draft">{ur ? 'مسودہ' : 'Draft'}</option><option value="published">{ur ? 'شائع شدہ' : 'Published'}</option><option value="archived">{ur ? 'محفوظ' : 'Archived'}</option></select></label>
 <label className="text-sm">{ur ? 'نمایاں ترتیب' : 'Featured sort order'}<input className={productInput} type="number" required min={-100000} max={100000} value={form.featured_sort_order} onChange={e => field('featured_sort_order', e.target.valueAsNumber)}/></label>
 <label className="text-sm flex gap-2"><input type="checkbox" checked={form.is_featured} onChange={e => field('is_featured', e.target.checked)}/>{ur ? 'نمایاں مصنوعہ' : 'Featured product'}</label>
 <div className="md:col-span-2 space-y-3"><h3 className={styles.sectionTitle}>{ur ? 'اشاعت کے تقاضے' : 'Publication requirements'}</h3>
 {product ? <ul className={styles.checks}>{checks.map(check => <li key={check.label}><AdminStatusBadge label={check.present ? (ur ? 'موجود' : 'Present') : (ur ? 'درکار' : 'Required')} variant={check.present ? 'success' : 'warning'}/>{check.label}</li>)}</ul> : <p className={styles.metadata}>{ur ? 'مسودہ بنائیں، پھر اس میں سائز اور تصدیق شدہ تصاویر شامل کریں۔' : 'Create a draft to add sizes and verified product images.'}</p>}
 <p className={styles.metadata}>{ur ? 'اشاعت کے وقت سرور مطابقت اور پرنٹ کی منظوری چیک کرتا ہے۔' : 'The server checks template compatibility and print approval on publication.'} <Link prefetch={false} href="/admin/templates" className={styles.link}>{ur ? 'پرنٹ ٹیمپلیٹس' : 'Manage print templates'}</Link>.</p></div>
 </fieldset><div className="p-5 border-t border-slate-100 flex flex-wrap gap-3 items-center">{editing ? <><button className={productButton} disabled={busy || conflict} type="submit">{busy ? (ur ? 'محفوظ ہو رہا ہے…' : 'Saving…') : productId ? (ur ? 'تبدیلیاں محفوظ کریں' : 'Save changes') : (ur ? 'مسودہ بنائیں' : 'Create draft')}</button>{product && <button type="button" disabled={busy} onClick={() => { if (!changed || window.confirm('Discard unsaved product edits?')) {
            setForm(base.current);
            setEditing(false);
        } }}>Cancel editing</button>}</> : <button type="button" className={productButton} disabled={busy} onClick={() => setEditing(true)}>{ur ? 'مصنوعہ میں ترمیم' : 'Edit product'}</button>}{conflict && <button type="button" disabled={busy} onClick={() => void rebase()}>Load latest version (keep edits)</button>}{product && <small>Version {product.catalog_version}</small>}</div></form></AdminCard>
 <ProductCategories ur={ur} categories={categories} onChange={setCategories} onSaved={c => { if (c.slug === 'qr-stickers' && c.is_active) { field('category_id', c.id); setEditing(true); setError(''); setNotice('QR Stickers category selected. Save the product to apply this selection.'); } }}/>
 {product && <><ProductVariants ur={ur} product={product} reload={async () => refresh(true)}/><ProductAssets ur={ur} product={product} reload={async () => refresh(true)}/></>}
 </>}
 <AdminConfirmDialog isOpen={confirm} title={ur ? 'مصنوعہ کی حالت بدلنے کی تصدیق' : 'Confirm product status change'} message={form.lifecycle_status === 'archived'
    ? (ur ? 'محفوظ کرنے سے مصنوعہ کیٹلاگ سے ہٹ جائے گا۔ سابقہ آرڈرز برقرار رہیں گے۔' : 'Archiving removes this product from the customer catalog and preserves existing orders.')
    : (ur ? 'اشاعت کے بعد مصنوعہ کسٹمر کیٹلاگ میں دستیاب ہو سکتا ہے۔ سرور اشاعت کے تقاضے چیک کرے گا۔' : 'Publishing can make this product available in the customer catalog. The server will check the publication requirements.')} confirmLabel={ur ? 'تصدیق اور محفوظ کریں' : 'Confirm and save'} loading={busy} variant={form.lifecycle_status === 'archived' ? 'danger' : 'primary'} onConfirm={() => void save()} onCancel={() => setConfirm(false)}/>
 </AdminPageContainer>;
}
