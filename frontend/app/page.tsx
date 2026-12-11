import type { Metadata } from "next";
import { Fragment, Suspense, type CSSProperties } from "react";
import { jsonLdScript } from "../lib/seo";
import { siteBaseUrl } from "../lib/site-url";
import { changeLanguage } from "./actions";
import { getLanguage, messages } from "../lib/i18n";
import { DecorativeQr, HomeIcon } from "../components/home-visual";
import { HomeMenu } from "../components/home-menu";
import { HomeHowSteps } from "../components/home-how-steps";
import { HomeCarryCards } from "../components/home-carry-cards";
import { HomeReveal } from "../components/home-reveal";
import { HomeScanDemo } from "../components/home-scan-demo";
import { HomeHeroStage } from "../components/home-hero-stage";
import { HomeAccountActions, HomeGuestActions } from "../components/home-account-actions";
import { FeaturedProductsSection } from "../components/featured-products-section";
import { ProductsSkeleton } from "../components/products-skeleton";
import { StoreCartBadge } from "../components/storefront-client";
import { homeDisplayFont } from "./home-fonts";
import "./home.css";

const IMAGE_BASE = "https://res.cloudinary.com/wur4yjvt/image/upload/v1796550753/";

const HOME_USE_CASES = {
  en: [
    { title: "Everyday Essentials", description: "Laptops, keys, water bottles and other daily belongings.", image: IMAGE_BASE + "uses-2.jpg", qr: "lost", focus: "50% 61%", focusMobile: "50% 100%" },
    { title: "Bags & Luggage", description: "Backpacks and luggage a finder can scan to reach you.", image: IMAGE_BASE + "uses-1.jpg", qr: "lost", focus: "50% 66%", focusMobile: "50% 94%" },
    { title: "Helmets & Riding Gear", description: "Emergency information within reach on a helmet.", image: IMAGE_BASE + "uses-3.jpg", qr: "ice", focus: "60% 100%", focusMobile: "50% 100%" },
    { title: "Cars & Travel", description: "Emergency details ready on your vehicle.", image: IMAGE_BASE + "uses-4.jpg", qr: "ice", focus: "58% 56%", focusMobile: "50% 100%" },
  ],
  ur: [
    { title: "روزمرہ کی ضروری چیزیں", description: "لیپ ٹاپ، چابیاں، پانی کی بوتلیں اور روزمرہ کی دیگر چیزیں۔", image: IMAGE_BASE + "uses-2.jpg", qr: "lost", focus: "50% 61%", focusMobile: "50% 100%" },
    { title: "بیگ اور سامان", description: "بیگ اور سامان جنہیں ملنے والا اسکین کر کے آپ تک پہنچ سکتا ہے۔", image: IMAGE_BASE + "uses-1.jpg", qr: "lost", focus: "50% 66%", focusMobile: "50% 94%" },
    { title: "ہیلمٹ اور رائیڈنگ گیئر", description: "ہیلمٹ پر ہنگامی معلومات تک آسان رسائی۔", image: IMAGE_BASE + "uses-3.jpg", qr: "ice", focus: "60% 100%", focusMobile: "50% 100%" },
    { title: "گاڑیاں اور سفر", description: "آپ کی گاڑی پر ہنگامی تفصیلات تیار۔", image: IMAGE_BASE + "uses-4.jpg", qr: "ice", focus: "58% 56%", focusMobile: "50% 100%" },
  ],
} as const;

const CARRY_COPY = {
  en: {
    eyebrow: "EVERYWHERE YOU GO",
    title: "Made for the things you carry",
    text: "From everyday belongings to travel essentials, SafeReturn helps keep you connected when it matters.",
    alt: (title: string) => `${title} with a SafeReturn QR sticker`,
    heroAlt: "A SafeReturn Lost QR sticker on the back of a laptop",
    howEyebrow: "HOW IT WORKS",
    portal: "Portal",
  },
  ur: {
    eyebrow: "جہاں بھی جائیں",
    title: "ان چیزوں کے لیے جو آپ ساتھ رکھتے ہیں",
    text: "روزمرہ کی چیزوں سے لے کر سفر کے سامان تک، SafeReturn ضرورت کے وقت آپ کو رابطے میں رکھنے میں مدد کرتا ہے۔",
    alt: (title: string) => `${title} پر SafeReturn QR اسٹیکر`,
    heroAlt: "لیپ ٹاپ کی پشت پر لگا SafeReturn گمشدہ QR اسٹیکر",
    howEyebrow: "طریقہ کار",
    portal: "پورٹل",
  },
} as const;

/** Headline split into masked words for the entrance; text content stays identical. */
function MaskedWords({ text, accent = 0 }: { text: string; accent?: number }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <>
      {words.map((word, index) => {
        const inner = <span style={{ "--i": index } as CSSProperties}>{word}</span>;
        return (
          <Fragment key={index}>
            <span className="home-word">{index >= words.length - accent ? <em>{inner}</em> : inner}</span>
            {index < words.length - 1 ? " " : null}
          </Fragment>
        );
      })}
    </>
  );
}

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const language = await getLanguage(),
    t = messages[language],
    h = t.home,
    ur = language === "ur",
    copy = CARRY_COPY[language];
  const signup = ur ? "اکاؤنٹ بنائیں" : "Sign up";
  const accountLabels = { login: h.login, signup, portal: copy.portal };
  const languageForm = (className: string) => (
    <form action={changeLanguage} className={className}>
      <input type="hidden" name="language" value={ur ? "en" : "ur"} />
      <button className="language-button" lang={ur ? "en" : "ur"}>
        {ur ? "English" : "اردو"}
      </button>
    </form>
  );
  const useCases = HOME_USE_CASES[language].map(item => ({ ...item, alt: copy.alt(item.title), tag: item.qr === "ice" ? h.iceName : h.lostName }));

  return (
    <div className={`home-page sr-theme ${homeDisplayFont.variable}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript({ "@context": "https://schema.org", "@type": "Organization", name: "SafeReturn", url: siteBaseUrl(), logo: `${siteBaseUrl()}/icon-192.png` }) }} />
      <span className="home-progress" aria-hidden="true" />
      <a href="#main" className="skip-link">
        {t.skip}
      </a>
      <header className="site-header home-header" data-scrolled="false" data-theme="light">
        <div className="home-container header-inner">
          <a className="brand home-brand" href="/" aria-label="SafeReturn">
            <img src="/icon-192.png" alt="" width="32" height="32" />
            <bdi>SafeReturn</bdi>
          </a>
          <nav className="desktop-nav" aria-label={t.menu}>
            <a href="#stickers">{t.products}</a>
            <a href="#how-it-works">{t.how}</a>
            <a href="#faq">{t.help}</a>
            <a href="/shop">{h.navShop}</a>
          </nav>
          <div className="home-header-actions">
            <StoreCartBadge ur={ur} />
            {languageForm("home-lang-desktop")}
            <Suspense fallback={<HomeGuestActions labels={accountLabels} />}>
              <HomeAccountActions labels={accountLabels} />
            </Suspense>
            <HomeMenu label={t.menu}>
              <a href="#stickers">{t.products}</a>
              <a href="#how-it-works">{t.how}</a>
              <a href="#faq">{t.help}</a>
              <a href="/shop">{h.navShop}</a>
              <Suspense fallback={<HomeGuestActions labels={accountLabels} menu />}>
                <HomeAccountActions labels={accountLabels} menu />
              </Suspense>
              {languageForm("home-menu-lang")}
            </HomeMenu>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <HomeReveal />
        {/* Hero: masked headline entrance, photo reveal with scan frame, scroll zoom */}
        <section className="home-hero" aria-labelledby="home-hero-title">
          <span className="home-hero-glow" aria-hidden="true" />
          <div className="home-container home-hero-grid">
            <div className="home-hero-copy">
              <p className="home-eyebrow home-hero-eyebrow">{t.eyebrow}</p>
              <h1 id="home-hero-title">
                <MaskedWords text={t.title} accent={ur ? 0 : 2} />
              </h1>
              <p className="home-intro">{t.intro}</p>
              <div className="home-actions">
                <a className="home-button home-primary" href="#stickers">
                  <span>{t.primary}</span>
                  <HomeIcon name="arrow" />
                </a>
                <a className="home-text-link home-underline" href="#how-it-works">{t.secondary}</a>
              </div>
              <ul className="home-trust">
                {[...t.chips.slice(0, 2), h.privacyChip].map(chip => (
                  <li key={chip}>
                    <HomeIcon name="check" />
                    {chip}
                  </li>
                ))}
              </ul>
            </div>
            <HomeHeroStage alt={copy.heroAlt} lost={t.lost} ice={t.ice} caption={h.shareLabel} />
          </div>
        </section>

        {/* Two purposes: choose the QR type; each action jumps to that product in the catalog below */}
        <section className="home-purposes" aria-labelledby="home-purpose-title">
          <div className="home-container">
            <header className="home-head home-head-split home-reveal">
              <div>
                <h2 id="home-purpose-title">{t.pair}</h2>
              </div>
              <p>{h.purposeIntro}</p>
            </header>
            <div className="home-purpose-split">
              {[
                { name: h.lostName, text: h.lostLine, best: h.lostBest, cta: h.lostCta, href: "#product-lost", icon: "tag" as const, className: "home-purpose-lost", button: "home-primary" },
                { name: h.iceName, text: h.iceLine, best: h.iceBest, cta: h.iceCta, href: "#product-ice", icon: "medical" as const, className: "home-purpose-ice", button: "home-light" },
              ].map(card => (
                <article className={"home-purpose " + card.className} key={card.icon}>
                  <span className="home-purpose-icon" aria-hidden="true"><HomeIcon name={card.icon} /></span>
                  <h3>{card.name}</h3>
                  <p className="home-purpose-text">{card.text}</p>
                  <p className="home-purpose-best"><span>{h.bestOn}</span> <bdi>{card.best}</bdi></p>
                  <a className={"home-button is-compact " + card.button} href={card.href}>
                    <span>{card.cta}</span>
                    <HomeIcon name="arrow" />
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Collection: live catalog API data, every product presented side by side */}
        <section className="home-collection" id="stickers" aria-labelledby="home-collection-title">
          <div className="home-container">
            <header className="home-head home-head-split home-reveal-side">
              <div>
                <h2 id="home-collection-title">{t.catalogTitle}</h2>
              </div>
              <div className="home-head-aside">
                <p>{h.collectionIntro}</p>
                <a className="home-text-link home-underline" href="/shop">
                  {h.allProducts}
                  <HomeIcon name="arrow" />
                </a>
              </div>
            </header>
            <Suspense fallback={<ProductsSkeleton language={language} />}>
              <FeaturedProductsSection language={language} emptyText={t.catalogEmpty} />
            </Suspense>
          </div>
        </section>

        {/* Things you carry: balanced 2 × 2 editorial photo grid (CSS-only motion) */}
        <HomeCarryCards items={useCases} title={copy.title} text={copy.text} titleId="home-carry-title" />

        {/* How it works: espresso surface expands in, timeline fills with scroll */}
        <section className="home-how home-sheet" id="how-it-works" aria-labelledby="home-how-title" data-header-theme="dark">
          <div className="home-how-surface">
            <div className="home-container home-how-grid">
              <HomeHowSteps
                steps={t.steps.map(([title, text]) => ({ title, text }))}
                head={
                  <header className="home-how-head">
                    <p className="home-eyebrow">{copy.howEyebrow}</p>
                    <h2 id="home-how-title">{t.stepsTitle}</h2>
                    <p>{h.howIntro}</p>
                    <a className="home-button home-light" href="/shop">
                      <span>{h.start}</span>
                      <HomeIcon name="arrow" />
                    </a>
                  </header>
                }
              />
            </div>
          </div>
        </section>

        {/* Personal by design: copies-to-one-profile diagram draws itself */}
        <section className="home-privacy" aria-labelledby="home-privacy-title">
          <div className="home-container home-privacy-grid">
            <div className="home-privacy-copy home-reveal">
              <p className="home-eyebrow">{h.privacyEyebrow}</p>
              <h2 id="home-privacy-title">{t.privacyTitle}</h2>
              <p>{t.privacyText}</p>
              <ul className="home-privacy-features">
                {[
                  { title: h.profileFeature, text: h.profileFeatureText, icon: "profile" as const },
                  { title: h.sharingFeature, text: h.sharingFeatureText, icon: "shield" as const },
                ].map(item => (
                  <li key={item.icon}>
                    <HomeIcon name={item.icon} />
                    <div>
                      <h3>{item.title}</h3>
                      <p>{item.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="home-privacy-links">
                <a className="home-text-link home-underline" href="#how-it-works">
                  {t.secondary}
                  <HomeIcon name="arrow" />
                </a>
                <a className="home-text-link home-underline" href="/help">
                  {h.privacyHelp}
                  <HomeIcon name="arrow" />
                </a>
              </div>
            </div>
            <figure className="home-copies">
              <div className="pv-stage" aria-hidden="true">
                <i className="pv-glow" />
                <svg className="pv-shield" viewBox="0 0 200 240"><path pathLength="1" d="M100 12 L180 42 V112 C180 168 144 205 100 228 C56 205 20 168 20 112 V42 Z" /></svg>
                <div className="pv-copies">
                  {[0, 1, 2].map(index => (
                    <img className="pv-sticker" key={index} style={{ "--i": index } as CSSProperties} src="/images/homepage/products/lost-qr.webp" alt="" width="848" height="1264" loading="lazy" decoding="async" />
                  ))}
                </div>
                <svg className="pv-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path pathLength="1" d="M0 20 C 40 20, 40 50, 100 50" />
                  <path pathLength="1" d="M0 50 L 100 50" />
                  <path pathLength="1" d="M0 80 C 40 80, 40 50, 100 50" />
                </svg>
                <div className="pv-profile">
                  <span className="pv-profile-head">
                    <span className="home-copies-avatar"><HomeIcon name="profile" /></span>
                    <span className="home-copies-type"><HomeIcon name="tag" />{t.lost}</span>
                  </span>
                  {[0, 1, 2].map(index => (
                    <span className="pv-row" key={index}><i /><b className="pv-toggle" data-on={index !== 1} /></span>
                  ))}
                </div>
              </div>
              <figcaption>
                <h3>{t.copiesTitle}</h3>
                <p>{t.copiesText}</p>
              </figcaption>
            </figure>
          </div>
          <div className="home-container">
            <HomeScanDemo copy={{ ...h.demo, lostTab: h.lostName, iceTab: h.iceName }} />
          </div>
        </section>

        {/* FAQ */}
        <section className="home-faq" id="faq" aria-labelledby="home-faq-title">
          <div className="home-container home-faq-grid">
            <div className="home-faq-head home-reveal">
              <p className="home-eyebrow">{h.faqEyebrow}</p>
              <h2 id="home-faq-title">{t.faqTitle}</h2>
              <p>{h.faqIntro}</p>
              <a className="home-text-link home-underline" href="/help">
                {h.support}
                <HomeIcon name="arrow" />
              </a>
            </div>
            <div className="home-faq-list">
              {t.faqs.map(([question, answer], index) => (
                <details key={question}>
                  <summary>
                    <span className="home-faq-num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                    <span className="home-faq-q">{question}</span>
                    <span className="home-faq-toggle" aria-hidden="true" />
                  </summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Closing: dark sheet over the FAQ; copy left, the real sticker pair right; footer continues it */}
        <section className="home-closing home-sheet" aria-labelledby="home-closing-title" data-header-theme="dark">
          <div className="home-closing-surface">
            <div className="home-container home-closing-grid">
              <div className="home-closing-inner">
                <p className="home-eyebrow">{h.closingEyebrow}</p>
                <h2 id="home-closing-title"><MaskedWords text={h.closingTitle} accent={1} /></h2>
                <p>{h.closingText}</p>
                <div className="home-closing-actions">
                  <a className="home-button home-light" href="/shop">
                    <span>{h.navShop}</span>
                    <HomeIcon name="arrow" />
                  </a>
                  <a className="home-text-link home-underline" href="/help">{h.support}</a>
                </div>
              </div>
              {/* The two original sticker templates as independent layers (decorative; not functional QR codes) */}
              <div className="cl-stage" aria-hidden="true">
                <i className="cl-glow" />
                <svg className="cl-rings" viewBox="0 0 400 400"><circle cx="200" cy="200" r="190" /><circle cx="200" cy="200" r="136" /></svg>
                <svg className="cl-trails" viewBox="0 0 400 420" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="cl-warm" x1="0" x2="1"><stop offset="0" stopColor="#ffb98a" stopOpacity="0" /><stop offset=".6" stopColor="#ffd9b8" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
                    <linearGradient id="cl-cool" x1="0" x2="1"><stop offset="0" stopColor="#4fd1c5" stopOpacity="0" /><stop offset=".6" stopColor="#9ff3e8" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
                  </defs>
                  <path className="t1" pathLength="1" d="M-20 360 C 100 300, 160 380, 260 220 S 360 90, 430 40" stroke="url(#cl-warm)" />
                  <path className="t2" pathLength="1" d="M-20 120 C 110 190, 170 70, 280 180 S 350 300, 430 360" stroke="url(#cl-cool)" />
                </svg>
                <div className="cl-rig">
                  <div className="cl-item is-lost"><div className="cl-float"><img className="cl-card" src="/images/homepage/products/lost-qr.webp" alt="" width="848" height="1264" loading="lazy" decoding="async" /></div></div>
                  <div className="cl-item is-ice"><div className="cl-float"><img className="cl-card" src="/images/homepage/products/ICE-QR.webp" alt="" width="847" height="1264" loading="lazy" decoding="async" /></div></div>
                </div>
              </div>
            </div>
            <aside className="home-container home-safety">
              <HomeIcon name="shield" />
              <p>{t.safety}</p>
            </aside>
          </div>
        </section>
      </main>

      <footer className="home-footer" data-header-theme="dark">
        <div className="home-container home-footer-main">
          <div className="home-footer-brand">
            <a className="brand home-brand" href="/">
              <img src="/icon-192.png" width="32" height="32" alt="" />
              <bdi>SafeReturn</bdi>
            </a>
            <p>{t.footer}</p>
            {languageForm("home-footer-lang")}
          </div>
          <nav aria-label={h.footerProducts}>
            <strong>{h.footerProducts}</strong>
            <a href="#product-lost">{h.lostName}</a>
            <a href="#product-ice">{h.iceName}</a>
            <a href="/shop">{h.navShop}</a>
            <a href="#how-it-works">{t.how}</a>
          </nav>
          <nav aria-label={h.footerSupport}>
            <strong>{h.footerSupport}</strong>
            <a href="#faq">{t.help}</a>
            <a href="/help">{h.support}</a>
            <a href="/activate">{h.activate}</a>
          </nav>
          <nav aria-label={h.footerAccount}>
            <strong>{h.footerAccount}</strong>
            <a href="/login">{h.login}</a>
            <a href="/signup">{signup}</a>
            <a href="/account">{h.account}</a>
            <a href="/orders">{h.orders}</a>
          </nav>
        </div>
        <div className="home-container home-footer-bottom">
          <small>
            <bdi>© 2026 SafeReturn</bdi>
          </small>
        </div>
      </footer>
    </div>
  );
}
