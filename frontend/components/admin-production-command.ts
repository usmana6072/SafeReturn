'use client';

import { useRef, useState } from 'react';
import { WorkflowRequestError } from '../lib/fulfillment-workflow';

export function useProductionCommand() {
    const lock = useRef(false);
    const ticket = useRef<{ body: string; key: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);

    async function run(body: string, send: (key: string) => Promise<void>, failed: (error: unknown, uncertain: boolean) => void) {
        if (lock.current || (ticket.current && ticket.current.body !== body)) return;
        lock.current = true;
        ticket.current ??= { body, key: crypto.randomUUID() };
        setBusy(true);
        try {
            await send(ticket.current.key);
            ticket.current = null;
            setUncertain(false);
        } catch (error) {
            const ambiguous = uncertain || !(error instanceof WorkflowRequestError) || error.status >= 500;
            if (!ambiguous) ticket.current = null;
            setUncertain(ambiguous);
            failed(error, ambiguous);
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return { run, busy, uncertain };
}

export function productionCommandError(error: unknown, uncertain: boolean, ur: boolean) {
    if (uncertain) return ur ? 'نتیجہ معلوم نہیں۔ اسی درخواست کو دوبارہ بھیجیں۔'
        : 'The result could not be confirmed. Retry the same request.';
    if (!ur && error instanceof WorkflowRequestError) return error.message;
    const code = error instanceof WorkflowRequestError ? error.code : undefined;
    const labels: Record<string, string> = {
        PRINT_REVISION_CHANGED: 'نیا پرنٹ ورژن موجود ہے۔ نیا ورژن کھولیں۔',
        PHYSICAL_QA_MISMATCH: 'پی ڈی ایف، پیمائش، تعداد اور جانچ کی تصدیق دیکھیں۔',
        PHYSICAL_QA_REQUIRED: 'روانگی کے لیے موجودہ پی ڈی ایف کی منظور شدہ عملی جانچ ضروری ہے۔',
        ITEM_QA_MISMATCH: 'آرڈر کی تمام اشیاء کی جانچ ضروری ہے۔',
        VERSION_MISMATCH: 'ترسیل کی حالت بدل گئی ہے۔ ریکارڈ تازہ کریں۔',
        INVALID_SHIPMENT_TRANSITION: 'موجودہ حالت سے یہ تبدیلی ممکن نہیں۔',
        ORDER_NOT_READY_TO_SHIP: 'سرور نے آرڈر کو ترسیل کے لیے اہل قرار نہیں دیا۔',
        TRACKING_REQUIRED: 'ٹریکنگ نمبر درج کریں۔',
        FORBIDDEN: 'رسائی اور دو مرحلہ تصدیق ضروری ہے۔',
    };
    return labels[code ?? ''] ?? 'درخواست مکمل نہیں ہوئی۔ ریکارڈ اور معلومات چیک کریں۔';
}
