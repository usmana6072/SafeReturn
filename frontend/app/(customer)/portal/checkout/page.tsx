import { CheckoutPage } from "../../../../components/checkout-page";

export const metadata = { title: "Checkout | SafeReturn" };

// Portal twin of /checkout (incl. ?orderId= payment step). The (customer) layout already
// requires a session; CheckoutPage keeps its own session check as well.
export default function Checkout({ searchParams }: { searchParams: Promise<{ orderId?: string | string[] }> }) {
  return <CheckoutPage searchParams={searchParams} context="portal" />;
}
