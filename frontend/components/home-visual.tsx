import type {ReactNode} from "react";
import { motionProps } from "../lib/scroll-motion";
export function HomeIcon({name}:{name:"tag"|"medical"|"shield"|"arrow"|"check"|"bag"|"profile"|"layers"|"scan"|"laptop"|"backpack"|"helmet"|"car"|"cart"|"edit"|"package"|"phone"|"message"|"menu"|"close"}){
 const icons:Record<string,ReactNode>={
 tag:<><path d="m3 4 7-1 11 11-7 7L3 10Z"/><circle cx="7" cy="7" r="1"/></>,
 medical:<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>,
 shield:<><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/></>,
 arrow:<path d="M4 12h16m-6-6 6 6-6 6"/>,
 check:<path d="m5 12 4 4L19 6"/>,
 bag:<><path d="M4 8h16l1 13H3ZM8 8V6a4 4 0 0 1 8 0v2"/></>,
 profile:<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0"/></>,
 layers:<><path d="m12 3 10 6-10 6L2 9ZM2 14l10 6 10-6M2 18l10 6 10-6"/></>,
 scan:<><path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M3 12h18"/></>,
 laptop:<><rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="M2 20h20l-2-4H4Z"/></>,
 backpack:<><path d="M7 8V6a5 5 0 0 1 10 0v2M5 9a3 3 0 0 0-3 3v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-7a3 3 0 0 0-3-3Z"/><path d="M7 9v4h10V9M8 16h8v5M5 9v9m14-9v9"/></>,
 helmet:<><path d="M3 14a9 9 0 0 1 18 0v2H7a4 4 0 0 1-4-2Z"/><path d="M12 5v5m-8 6-2 2h7m12-2h-3"/></>,
 cart:<><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 2h2l2.7 12.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6L22 7H5.1"/></>,
 edit:<><path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7.4 18.6 3 20l1.4-4.4Z"/></>,
 package:<><path d="m7.5 4.3 9 5.2"/><path d="M21 8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></>,
 phone:<><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></>,
 message:<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>,
 menu:<path d="M4 6h16M4 12h16M4 18h16"/>,
 close:<path d="M18 6 6 18M6 6l12 12"/>,
 car:<><path d="m5 11 2-5h10l2 5 2 2v5h-2v2h-3v-2H8v2H5v-2H3v-5Z"/><path d="M5 11h14M5 15h3m8 0h3"/><circle cx="7" cy="15" r="1"/><circle cx="17" cy="15" r="1"/></>
 };
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{icons[name]}</svg>;
}
export function DecorativeQr(){
 // Decorative geometry, deliberately not an encoded or activatable QR identity.
 return <svg className="home-qr-art" viewBox="0 0 100 100" aria-hidden="true" focusable="false" fill="currentColor"><path fillRule="evenodd" d="M5 5h27v27H5Zm5 5v17h17V10ZM68 5h27v27H68Zm5 5v17h17V10ZM5 68h27v27H5Zm5 5v17h17V73Z"/><path d="M15 15h7v7h-7Zm63 0h7v7h-7ZM15 78h7v7h-7ZM43 8h6v11h-6Zm10 15h8v9h-8ZM40 39h12v8H40Zm19-2h8v15h-8ZM76 43h17v7H76ZM7 43h20v7H7Zm8 12h8v6h-8ZM39 57h9v17h-9Zm17 6h10v8H56Zm21-6h7v14h-7ZM88 76h7v19h-7ZM56 82h13v7H56Zm-15 5h7v8h-7ZM72 87h8v8h-8Z"/></svg>;
}
export function HomeVisual({lost,ice,caption,illustration}:{lost:string;ice:string;caption:string;illustration:string}){
 return <figure className="home-visual" aria-label={illustration} {...motionProps("scale", { delay: 120 })}><div className="home-visual-stage">
 <svg className="home-bag-art" viewBox="0 0 360 390" fill="none" aria-hidden="true"><ellipse cx="178" cy="363" rx="144" ry="14" fill="#352525" opacity=".07"/><path d="M90 95h179l33 226c2 19-7 29-25 29H77c-18 0-27-10-24-29Z" fill="#d9c4b5"/><path d="M111 102V72c0-36 26-54 66-54s67 18 67 54v30" stroke="#864431" strokeWidth="20"/><path d="M98 98h159l16 244H73Z" fill="#e6d6c8"/><path d="M89 120h173M108 111l-5 228M249 111l8 228" stroke="#c8b3a3" strokeWidth="2"/><path d="m75 283 16-160 8-18M278 283l-17-160-8-18" stroke="#bfaaa0" strokeWidth="2"/><rect x="137" y="127" width="81" height="31" rx="5" fill="#b89d8f" opacity=".75"/></svg>
 <div className="home-demo-tag home-demo-lost" aria-hidden="true"><span className="home-tag-hole"/><span className="home-tag-brand">SafeReturn</span><HomeIcon name="tag"/><strong>{lost}</strong><DecorativeQr/></div>
 <div className="home-demo-tag home-demo-ice" aria-hidden="true"><span className="home-tag-hole"/><span className="home-tag-brand">SafeReturn</span><HomeIcon name="medical"/><strong>{ice}</strong><DecorativeQr/></div>
 </div><figcaption>{caption}</figcaption></figure>;
}
