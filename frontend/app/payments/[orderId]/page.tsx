import { notFound, redirect } from "next/navigation";
import { uuid } from "../../../lib/qr-contract";
import { commercePaths } from "../../../lib/commerce-context";

export default async function Payment({ params }: { params: Promise<{ orderId: string }> }) {
    const { orderId } = await params;
    if (!uuid(orderId)) notFound();
    // Payment belongs to the customer's order history, so it opens inside the portal (CP.01.03).
    redirect(commercePaths("portal").payment(orderId));
}
