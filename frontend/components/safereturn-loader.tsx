import styles from "./safereturn-loader.module.css";

type Variant = "fullscreen" | "page" | "section" | "inline";
type LoaderProps = {
  variant?: Variant;
  size?: number;
  ur?: boolean;
  message?: string;
  label?: string;
  showBrand?: boolean;
  showMessage?: boolean;
  announce?: boolean;
  decorative?: boolean;
  className?: string;
};

const sizes: Record<Variant, number> = { fullscreen: 98, page: 64, section: 44, inline: 18 };

export function SafeReturnLoader({
  variant = "section", size = sizes[variant], ur = false,
  message = ur ? "براہِ کرم انتظار کریں" : "Please wait", label = message,
  showBrand = variant === "fullscreen", showMessage = true, announce = variant !== "inline",
  decorative = false, className,
}: LoaderProps) {
  const inline = variant === "inline";
  return <span className={[styles.loader, styles[variant], className].filter(Boolean).join(" ")}
    data-loader={variant} lang={ur ? "ur" : "en"} dir={ur ? "rtl" : "ltr"}
    aria-hidden={decorative || undefined}>
    <span className={styles.visual} aria-busy={inline || decorative ? undefined : true}>
      <svg className={styles.mark} width={size} height={size} viewBox="0 0 100 100"
        aria-hidden="true" focusable="false" direction="ltr" style={{ width: size, height: "auto" }}>
        <circle className={styles.outline} cx="50" cy="50" r="48"/>
        <circle className={styles.inner} cx="50" cy="50" r="34"/>
        <g className={styles.orbit}>
          <path opacity=".24" d="M 12.2 20.4 A 48 48 0 0 1 35.2 4.35"/>
          <path opacity=".58" d="M 35.2 4.35 A 48 48 0 0 1 68 5.5"/>
          <path d="M 68 5.5 A 48 48 0 0 1 95.65 35.2"/>
        </g>
        {/* Decorative finder shapes without encoded data. */}
        <path className={styles.symbol} d="M31 31h16v16H31zm22 0h16v16H53zM31 53h16v16H31zM53 53h6v6h-6zm10 0h6v16h-6zm-10 10h6v6h-6z"/>
      </svg>
      {showBrand && <bdi className={styles.brand} dir="ltr" lang="en" aria-hidden="true">SafeReturn</bdi>}
    </span>
    {!decorative && <span className={showMessage ? styles.message : styles.srOnly}
      role={announce ? "status" : undefined} aria-live={announce ? "polite" : undefined}>
      {showMessage && label !== message && <span aria-hidden="true">{message}</span>}
      <span className={showMessage && label === message ? undefined : styles.srOnly}>{label}</span>
    </span>}
  </span>;
}
