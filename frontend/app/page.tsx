import { Suspense } from "react";
import { changeLanguage } from "./actions";
import { getLanguage, messages } from "../lib/i18n";
import { HomeIcon, HomeVisual } from "../components/home-visual";
import { HomeMenu } from "../components/home-menu";
import { HomeHowSteps } from "../components/home-how-steps";
import { HomeCarryCards } from "../components/home-carry-cards";
import { ScrollMotionRoot } from "../components/scroll-motion-root";
import { FeaturedProductsSection } from "../components/featured-products-section";
import { ProductsSkeleton } from "../components/products-skeleton";
import { StoreCartBadge } from "../components/storefront-client";
import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";
import "./home.css";

const HOME_USE_CASES = [
  {
    title: "Everyday Essentials",
    description: "Help return your lost belongings.",
    image: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796550753/uses-2.jpg",
  },
  {
    title: "Bags & Luggage",
    description: "Stay connected to your belongings.",
    image: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796550753/uses-1.jpg",
  },
  {
    title: "Helmets & Riding Gear",
    description: "Make emergency information accessible.",
    image: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796550753/uses-3.jpg",
  },
  {
    title: "Cars & Travel",
    description: "Keep emergency details accessible on the go.",
    image: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796550753/uses-4.jpg",
  },
] as const;

export default async function Home() {
  const language = await getLanguage(),
    t = messages[language],
    h = t.home,
    ur = language === "ur";
  const signup = ur ? "اکاؤنٹ بنائیں" : "Sign up";
  const languageForm = (className: string) => (
    <form action={changeLanguage} className={className}>
      <input type="hidden" name="language" value={ur ? "en" : "ur"} />
      <button className="language-button" lang={ur ? "en" : "ur"}>
        {ur ? "English" : "اردو"}
      </button>
    </form>
  );

  return (
    <div className="home-page sr-theme">
      <ScrollMotionRoot />
      <a href="#main" className="skip-link">
        {t.skip}
      </a>
      <header className="site-header home-header" data-scrolled="false">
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
            <a className="home-auth-link" href="/login">{h.login}</a>
            <a className="home-signup-link" href="/signup">{signup}</a>
            <HomeMenu label={t.menu}>
              <a href="#stickers">{t.products}</a>
              <a href="#how-it-works">{t.how}</a>
              <a href="#faq">{t.help}</a>
              <a href="/shop">{h.navShop}</a>
              <a className="home-menu-login" href="/login">{h.login}</a>
              <a className="home-menu-signup" href="/signup">{signup}</a>
              {languageForm("home-menu-lang")}
            </HomeMenu>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section className="home-container home-hero">
          <div className="home-hero-copy">
            <h1 {...motionProps("up")}>{t.title}</h1>
            <p className="home-intro" {...motionProps("up", { delay: 60 })}>{t.intro}</p>
            <div className="home-actions" {...motionProps("up", { delay: 100 })}>
              <a className="home-button home-primary" href="#stickers">
                {t.primary}
                <HomeIcon name="arrow" />
              </a>
              <a className="home-text-link" href="#how-it-works">{t.secondary}</a>
            </div>
          </div>
          <HomeVisual lost={t.lost} ice={t.ice} caption={h.shareLabel} illustration={h.illustration} />
          <ul className="home-trust" {...motionProps("fade", { delay: 140 })}>
            {[...t.chips.slice(0, 2), h.privacyChip].map((chip) => (
              <li key={chip}>
                <HomeIcon name="check" />
                {chip}
              </li>
            ))}
          </ul>
        </section>

        <section className="home-purpose-section">
          <div className="home-container">
            <div className="home-section-head" {...motionProps("up")}>
              <h2>{t.pair}</h2>
              <p>{h.purposeIntro}</p>
            </div>
            <div className="home-purpose-grid" {...motionGroup()}>
              {[
                { title: t.lost, text: t.lostText, icon: "tag" as const, className: "home-purpose-lost" },
                { title: t.ice, text: t.iceText, icon: "medical" as const, className: "home-purpose-ice" },
              ].map((card) => (
                <a className={"home-purpose-card " + card.className} href="#stickers" key={card.icon} {...motionItem()} {...motionProps("up")}>
                  <span className="home-purpose-icon">
                    <HomeIcon name={card.icon} />
                  </span>
                  <h3>{card.title}</h3>
                  <p>{card.text}</p>
                  <span className="home-card-link">
                    {h.viewCollection}
                    <HomeIcon name="arrow" />
                  </span>
                </a>
              ))}
            </div>
            <p className="home-profile-note" {...motionProps("fade")}>
              <HomeIcon name="profile" />
              {t.profileNote}
            </p>
          </div>
        </section>

        <section className="home-collection" id="stickers">
          <div className="home-container">
            <div className="home-section-head" {...motionProps("up")}>
              <h2>{t.catalogTitle}</h2>
              <p>{h.collectionIntro}</p>
            </div>
            <Suspense fallback={<ProductsSkeleton language={language} />}>
              <FeaturedProductsSection language={language} emptyText={t.catalogEmpty} />
            </Suspense>
          </div>
        </section>

        <section className="home-container home-carry-section" aria-labelledby="home-carry-title">
          <div className="home-section-head" {...motionProps("up")}>
            <h2 id="home-carry-title">Made for the things you carry</h2>
            <p>From everyday belongings to travel essentials, SafeReturn helps keep you connected when it matters.</p>
          </div>
          <HomeCarryCards items={HOME_USE_CASES} />
        </section>

        <section className="home-container home-how" id="how-it-works">
          <header className="home-section-head" {...motionProps("up")}>
            <h2>{t.stepsTitle}</h2>
            <p>{h.howIntro}</p>
          </header>
          <HomeHowSteps steps={t.steps.map(([title, text]) => ({ title, text }))} />
        </section>

        <section className="home-container home-privacy">
          <div className="home-privacy-heading" {...motionProps("up")}>
            <h2>{t.privacyTitle}</h2>
            <p>{t.privacyText}</p>
            <a className="home-text-link" href="#how-it-works">
              {t.secondary}
              <HomeIcon name="arrow" />
            </a>
          </div>
          <div className="home-privacy-features" {...motionGroup()}>
            {[
              { title: h.profileFeature, text: h.profileFeatureText, icon: "profile" as const },
              { title: t.copiesTitle, text: t.copiesText, icon: "layers" as const },
              { title: h.sharingFeature, text: h.sharingFeatureText, icon: "shield" as const },
            ].map((item) => (
              <article key={item.icon} {...motionItem()} {...motionProps("up")}>
                <HomeIcon name={item.icon} />
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="home-container home-faq" id="faq">
          <div {...motionProps("up")}>
            <h2>{t.faqTitle}</h2>
            <p>{h.faqIntro}</p>
            <a className="home-text-link" href="/help">
              {h.support}
              <HomeIcon name="arrow" />
            </a>
          </div>
          <div className="home-faq-list" {...motionGroup()}>
            {t.faqs.map(([question, answer]) => (
              <details key={question} {...motionItem()} {...motionProps("up")}>
                <summary>
                  {question}
                  <span aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="home-container home-closing">
          <div {...motionProps("up")}>
            <h2>{h.closingTitle}</h2>
            <p>{h.closingText}</p>
          </div>
          <a className="home-button" href="/shop" {...motionProps("up", { delay: 80 })}>
            {h.navShop}
            <HomeIcon name="arrow" />
          </a>
        </section>

        <aside className="home-container home-safety">
          <HomeIcon name="shield" />
          <p {...motionProps("fade")}>{t.safety}</p>
        </aside>
      </main>

      <footer className="home-footer">
        <div className="home-container home-footer-main">
          <div>
            <a className="brand home-brand" href="/">
              <img src="/icon-192.png" width="32" height="32" alt="" />
              <bdi>SafeReturn</bdi>
            </a>
            <p>{t.footer}</p>
          </div>
          <nav aria-label={h.footerNavigate}>
            <strong>{h.footerNavigate}</strong>
            <a href="#stickers">{t.products}</a>
            <a href="#how-it-works">{t.how}</a>
            <a href="#faq">{t.help}</a>
          </nav>
          <nav aria-label={h.footerAccount}>
            <strong>{h.footerAccount}</strong>
            <a href="/account">{h.account}</a>
            <a href="/shop">{h.navShop}</a>
            <a href="/help">{h.support}</a>
            <a href="/login">{h.login}</a>
          </nav>
        </div>
        <div className="home-container home-footer-bottom">
          <small>
            <bdi>© 2026 SafeReturn</bdi>
          </small>
          <small>English · اردو</small>
        </div>
      </footer>
    </div>
  );
}
