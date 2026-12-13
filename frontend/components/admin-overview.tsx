"use client";
import { SafeReturnLoader } from "./safereturn-loader";
import {useCallback,useEffect,useState} from 'react';
import {AdminCard,AdminEmptyState} from './admin-ui';
import {useAdminRole} from './admin-shell';
import {parseTrends} from '../lib/phase13-contract';
import {usePhase13Read} from '../lib/use-phase13-read';
import {dashboardSeries} from '../lib/dashboard-contract';
import {adminMessages} from '../lib/admin-messages';
import styles from './admin-phase13.module.css';
export function OverviewDashboard({ ur = false, trendsAdmitted = false }: { ur?: boolean; trendsAdmitted?: boolean }) {
  const t = adminMessages[ur ? "ur" : "en"];
  return <section className={styles.screen} dir={ur ? "rtl" : "ltr"} aria-label={t.overview}>
    <AdminEmptyState kind="restricted" heading="h2" title={t.summaryUnavailable} description={t.summaryRestricted}/>
    {trendsAdmitted ? <TrendData ur={ur}/> : <AdminEmptyState kind="unavailable" heading="h2"
      title={t.trendsUnavailable} description={t.trendsRestricted}/>}
  </section>;
}
function TrendData({ur}:{ur:boolean}){const role=useAdminRole(),roleKey=role.authenticatedRoles.join(',');const parse=useCallback((v:unknown,q:URLSearchParams)=>parseTrends(v,q,roleKey.split(',')),[roleKey]);const read=usePhase13Read('trends',parse),[timezone,setTimezone]=useState('UTC');useEffect(()=>{const value=new URLSearchParams(location.search).get('display_timezone');if(value==='Asia/Karachi')setTimezone(value);},[]);return <>
 <AdminCard><div className={styles.body}><h2>Dashboard trends</h2><p>Fixed 30 completed UTC days, daily buckets. Display timezone changes labels only. Current-day observations and custom ranges are unavailable. Counts describe currently retained evidence; later reads may differ.</p><div className={styles.toolbar}><label>Display timezone<select value={timezone} onChange={e=>{setTimezone(e.target.value);void read.load(new URLSearchParams({display_timezone:e.target.value}));}}><option>UTC</option><option>Asia/Karachi</option></select></label><button disabled={read.busy} onClick={()=>void read.load(read.query.current)}>Refresh Dashboard Trends</button></div>{read.busy&&<SafeReturnLoader variant="section" ur={ur} message={ur ? "رجحانات لوڈ ہو رہے ہیں" : "Loading trends…"}/>}{read.error&&<p role="alert">{read.error}</p>}{read.data&&<><p>As of <time dateTime={read.data.as_of}>{read.data.as_of}</time>. This is a recorded observation, not a continuously current total.</p><p>UTC range: {read.data.range_start} to {read.data.range_end} (end exclusive).</p></>}</div></AdminCard>
 {read.data&&!read.data.series.length&&<AdminEmptyState title="No authorized trend series" description="No series is provided for the current roles; unavailable data is not zero."/>}
 {read.data?.series.map(series=><AdminCard key={series.series_id}><section className={styles.body}><h2>{dashboardSeries[series.series_id].label[0]}</h2>{series.status==='unavailable'?<p>Not Available — {series.reason_code}</p>:<><p>Counts below 1,000 are exact; 1,000+ is capped and the exact total is unavailable. No missing observations are interpolated.</p><div className={styles.chart} aria-hidden="true">{series.buckets.map(b=><div key={b.start} className={styles.bar} style={{height:(b.count.value/Math.max(1,...series.buckets.map(v=>v.count.value))*100)+'%'}}/>)}</div><details><summary>Daily observations — accessible table</summary><div className={styles.scroll} role="region" aria-label={series.series_id+' daily observations'} tabIndex={0}><table><thead><tr><th>Bucket start ({read.data!.display_timezone})</th><th>Bucket end (exclusive)</th><th>Count</th><th>Precision</th></tr></thead><tbody>{series.buckets.map(b=><tr key={b.start}><td>{new Intl.DateTimeFormat('en-GB',{timeZone:read.data!.display_timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(b.start))}</td><td>{new Intl.DateTimeFormat('en-GB',{timeZone:read.data!.display_timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(b.end))}</td><td>{b.count.value}{!b.count.is_exact?' +':''}</td><td>{b.count.is_exact?'Exact':'Capped; exact total unavailable'}</td></tr>)}</tbody></table></div></details></>}</section></AdminCard>)}
 </>;}
