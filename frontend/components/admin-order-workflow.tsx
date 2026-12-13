'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ManagementStatus, ManagementTable, managementDate, type OrderActionsAccess } from './admin-management';
import management from './admin-management.module.css';
import { useEffect, useState } from 'react';
import { AdminCard, AdminPageContainer, AdminPageHeader } from './admin-ui';
import { orderStatus } from '../lib/order-status';
import { workflowRequest, type OrderSummary } from '../lib/fulfillment-workflow';
export { OrderShipmentForm } from './admin-shipment-workflow';

export function OrderDetails({ orderId, ur, access }: { orderId: string; ur: boolean; access: OrderActionsAccess }) {
  const [order, setOrder] = useState<OrderSummary | null>(null);
  const [error, setError] = useState(false);
  const search = useSearchParams();
  const back = new URLSearchParams(search.get('return') ?? '');
  const supported = ['order_number', 'order_status', 'payment_status', 'fulfillment_status', 'from', 'through', 'sort', 'limit'];
  for (const key of new Set(back.keys())) if (!supported.includes(key)) back.delete(key);
  useEffect(() => {
    const controller = new AbortController();
    workflowRequest<OrderSummary>('order', orderId, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
      .then(value => { if (!controller.signal.aborted) setOrder(value); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [orderId]);

  const t = (en: string, u: string) => ur ? u : en;
  const unavailable = t('Unavailable', 'دستیاب نہیں');
  const money = (value?: string) => value === undefined ? unavailable : order?.currency_code + ' ' + value;
  const columns = [t('Product', 'مصنوعات'), t('Variant and size', 'قسم اور سائز'), t('Copies', 'تعداد'), t('Unit price', 'فی قیمت'), t('Line total', 'قطار کی رقم')];
  const printStatus = order?.print_status;
  const steps = order ? [
    [t('Order placed', 'آرڈر درج'), order.placed_at ? managementDate(order.placed_at, ur) : order.order_status === 'draft' ? t('Draft', 'مسودہ') : unavailable],
    [t('Payment', 'ادائیگی'), orderStatus(order.payment_status, ur)],
    [t('QR allocation', 'QR کی تخصیص'), ['allocated','packed','dispatched','delivered'].includes(order.fulfillment_status)
      ? orderStatus('allocated', ur) : order.fulfillment_status === 'unallocated' ? orderStatus('unallocated', ur) : unavailable],
    [t('PDF preparation', 'پی ڈی ایف کی تیاری'), printStatus ? orderStatus(printStatus, ur) : unavailable],
    [t('Physical QA', 'عملی جانچ'), printStatus === 'qa_passed' ? orderStatus(printStatus, ur) : unavailable],
    [t('Shipment', 'ترسیل'), ['packed','dispatched','delivered','exception'].includes(order.fulfillment_status) ? orderStatus(order.fulfillment_status, ur) : unavailable],
    [t('Delivery', 'وصولی'), order.fulfillment_status === 'delivered' ? orderStatus('delivered', ur) : unavailable],
  ] : [];
  return <AdminPageContainer>
    <AdminPageHeader title={order?.order_number ?? t('Order details', 'آرڈر کی تفصیل')}
      description={order ? managementDate(order.placed_at ?? order.created_at, ur) : undefined}
      actions={<Link className={management.link} href={'/admin/orders' + (back.size ? '?' + back : '')} prefetch={false}>{t('Back to orders', 'آرڈرز پر واپس جائیں')}</Link>}/>
    {error ? <p role="alert" className={management.notice}>{t('Could not open this order. Check your access or try again.', 'آرڈر نہیں کھل سکا۔ اجازت چیک کریں یا دوبارہ کوشش کریں۔')}</p>
      : !order ? <SafeReturnLoader variant="section" ur={ur} message={t('Loading order…', 'آرڈر لوڈ ہو رہا ہے…')}/> : <>
      <div className={management.actions}>
        <ManagementStatus value={order.order_status} ur={ur}/>
        <ManagementStatus value={order.payment_status} ur={ur}/>
        {access.payment && order.order_status !== 'draft' &&
          <Link className={management.link} href={'/admin/payments/review?orderId=' + orderId} prefetch={false}>{t('Payment records', 'ادائیگی کا ریکارڈ')}</Link>}
        {access.print && order.payment_status === 'verified' &&
          <Link className={management.link} href={'/admin/print-jobs?orderId=' + orderId} prefetch={false}>{t('Print jobs and physical QA', 'پرنٹ اور عملی جانچ')}</Link>
        }
        {access.shipment && order.payment_status === 'verified' &&
          <Link className={management.link} href={'/admin/orders/' + orderId + '/shipment'} prefetch={false}>{t('Shipment workflow', 'ترسیل کا عمل')}</Link>
        }
      </div>
      <div className={management.columns}>
        <div className={management.stack}>
          <AdminCard className={management.section}>
            <h2>{t('Ordered items', 'آرڈر کی اشیاء')}</h2>
            {order.single_qr_items?.length ? <>
              <p>{t('QR identities', 'QR شناختیں')} <bdi>{order.single_qr_items.length}</bdi></p>
              <ManagementTable label={t('Historical order items', 'آرڈر کی محفوظ اشیاء')} columns={columns}>
                {order.single_qr_items.map((item, index) => <tr role="row" key={index}>
                  <td role="cell" data-label={columns[0]}><div><strong>{item.product_name_snapshot}</strong><br/>
                    {item.qr_type_snapshot === 'lost' ? t('Lost & Found', 'گمشدہ اور ملنے والی اشیاء') : t('Emergency ICE', 'ہنگامی رابطہ')}</div></td>
                  <td role="cell" data-label={columns[1]}><div>{item.sizes.map((size, sizeIndex) => <div key={sizeIndex}>{size.variant} <bdi>{size.size_mm} mm × {size.copies}</bdi></div>)}</div></td>
                  <td role="cell" data-label={columns[2]}><bdi>{item.quantity}</bdi></td>
                  <td role="cell" data-label={columns[3]}><bdi>{money(item.unit_price)}</bdi></td>
                  <td role="cell" data-label={columns[4]}><bdi>{money(item.line_total)}</bdi></td>
                </tr>)}
              </ManagementTable>
            </> : order.order_items.length ? <ul>{order.order_items.map((item, index) => <li key={index}>{item.product_name_snapshot} <bdi>× {item.quantity}</bdi></li>)}</ul>
              : <p>{t('No items recorded.', 'کوئی شے درج نہیں۔')}</p>}
          </AdminCard>
          <AdminCard className={management.section}>
            <h2>{t('Order workflow', 'آرڈر کا عمل')}</h2>
            <dl className={management.facts}>{steps.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
          </AdminCard>
        </div>
        <AdminCard className={management.section}>
          <h2>{t('Order amounts', 'آرڈر کی رقوم')}</h2>
          <dl className={management.facts}>{([
            ['subtotal', t('Subtotal', 'ذیلی میزان')], ['shipping', t('Shipping', 'ترسیلی خرچ')],
            ['tax', t('Tax', 'ٹیکس')], ['discount', t('Discount', 'رعایت')], ['total', t('Total', 'کل رقم')],
          ] as const).map(([key, label]) => <div key={key}><dt>{label}</dt><dd><bdi>{money(order.amounts?.[key] ?? (key === 'total' ? order.total_pkr : undefined))}</bdi></dd></div>)}</dl>
        </AdminCard>
      </div>
    </>}
  </AdminPageContainer>;
}
