import { Suspense } from "react";
import { getLanguage } from "../lib/i18n";
import { customerSession, unreadMessages } from "../lib/customer-dashboard";
import { filterFromParam, type Filter } from "../lib/qr-presentation";
import { IndependentQRs } from "./independent-qr";
import { QRLibrarySkeleton, type FinderHints } from "./qr-library-cards";

async function Library({ ur, initialFilter }: { ur: boolean; initialFilter: Filter }) {
  const finder: FinderHints = {};
  const session = await customerSession();
  if (session) {
    // Reuse the shell's unread page and send only counts to the cards.
    const page = await unreadMessages(session.token).catch(() => null);
    for (const message of page?.items ?? []) {
      const hint = finder[message.qr_id];
      if (hint) hint.count++;
      else finder[message.qr_id] = { count: 1, partial: !!page?.more };
    }
  }
  return <IndependentQRs ur={ur} finder={finder} initialFilter={initialFilter}/>;
}

/** `?show=` lets dashboard shortcuts open a filtered list (attention | ready | active | lost | ice); anything else is ignored. */
export async function QRLibraryPage({ searchParams }: { searchParams?: Promise<{ show?: string | string[] }> }) {
  const [ur, query] = await Promise.all([getLanguage().then(language => language === "ur"), searchParams ?? Promise.resolve({} as { show?: string })]);
  return <Suspense fallback={<QRLibrarySkeleton ur={ur}/>}><Library ur={ur} initialFilter={filterFromParam(query.show)}/></Suspense>;
}
