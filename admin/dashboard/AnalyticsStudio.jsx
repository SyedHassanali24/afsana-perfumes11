import { useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, CalendarDays, Copy, Link2,
  CheckCircle2, Clock3, Download, Eye, Gauge, Globe2, Heart, MapPin, MousePointerClick,
  Package, RefreshCw, Search, ShieldCheck, ShoppingBag, Sparkles, Timer, TrendingUp,
  Users, Zap,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import Card from '../components/Card';
import Button from '../components/Button';
import useApi from '../../src/hooks/useApi';
import { analyticsApi } from '../../src/services';

const COLORS = ['#6854d9','#16a37a','#e0a63a','#3b82c4','#d46b98','#718096','#8a6b4f'];
const TAB_LIST = [
  ['overview','Overview',Activity],
  ['visitors','Visitors',Users],
  ['geography','Geography',Globe2],
  ['behaviour','Behaviour',Eye],
  ['conversions','Conversions',TrendingUp],
  ['marketing','Marketing',MousePointerClick],
  ['performance','Performance',Gauge],
  ['intelligence','Intelligence',Sparkles],
  ['reports','Reports & alerts',CalendarDays],
];
const fmt = (value) => new Intl.NumberFormat('en').format(Number(value) || 0);
const pct = (value) => (Number(value) || 0).toFixed(1) + '%';
const duration = (seconds) => {
  const n = Math.max(0, Math.round(Number(seconds) || 0));
  if (n < 60) return n + ' sec';
  const minutes = Math.floor(n / 60);
  const rest = n % 60;
  return minutes + 'm ' + rest + 's';
};
const money = (value) => 'PKR ' + fmt(Math.round(Number(value) || 0));
const dateLabel = (value) => String(value || '').slice(5);

function Metric({ label, value, detail, icon: Icon, tone = 'purple' }) {
  const tones = {
    purple: 'bg-[#f1efff] text-[#6654cb]',
    green: 'bg-[#eaf7f0] text-[#16835e]',
    amber: 'bg-[#fff7e8] text-[#b7791f]',
    blue: 'bg-[#edf5ff] text-[#3977bd]',
    rose: 'bg-[#fff0f4] text-[#c25e82]',
  };
  return (
    <div className="min-w-0 rounded-2xl border border-[#e9e8ef] bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-[#70758a]">{label}</p>
        <span className={'grid h-9 w-9 shrink-0 place-items-center rounded-xl ' + tones[tone]}><Icon className="h-4 w-4"/></span>
      </div>
      <p className="mt-3 truncate text-2xl font-semibold tracking-tight text-[#20243a]">{value}</p>
      {detail && <p className="mt-1 text-[11px] leading-5 text-[#8790a4]">{detail}</p>}
    </div>
  );
}
function Panel({ title, subtitle, action, children, className = '' }) {
  return (
    <Card className={'min-w-0 rounded-2xl border border-[#e9e8ef] bg-white ' + className}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-sm font-semibold text-[#24283d]">{title}</h3>{subtitle && <p className="mt-1 text-[11px] leading-5 text-[#858da0]">{subtitle}</p>}</div>
        {action}
      </div>
      {children}
    </Card>
  );
}
function Empty({ children = 'Data will appear here after new visits are recorded.' }) {
  return <div className="grid min-h-28 place-items-center rounded-xl border border-dashed border-[#dfe2eb] px-4 py-6 text-center text-xs leading-5 text-[#8a91a3]">{children}</div>;
}
function SimpleTable({ columns, rows, empty = 'No data recorded yet.' }) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[440px] text-left text-xs">
        <thead><tr className="border-b border-[#ececf2] text-[10px] uppercase tracking-wide text-[#8a91a3]">{columns.map((column) => <th key={column.key} className={'py-3 pr-4 font-medium ' + (column.align === 'right' ? 'text-right' : '')}>{column.label}</th>)}</tr></thead>
        <tbody>{rows.map((row,index) => <tr key={row.id || row.key || row.path || row.name || row.query || row.campaign || row.coupon || row.city || row.segment || index} className="border-b border-[#f0f0f5] last:border-0">
          {columns.map((column) => <td key={column.key} className={'py-3 pr-4 text-[#535a70] ' + (column.align === 'right' ? 'text-right tabular-nums' : '')}>{column.render ? column.render(row) : (row[column.key] ?? '—')}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  );
}
function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-xl border border-[#e6e5ed] bg-white px-3 py-2 text-xs shadow-lg">
    <p className="mb-1 font-medium text-[#24283d]">{label}</p>
    {payload.map((entry) => <p key={entry.dataKey} className="text-[#667085]">{entry.name || entry.dataKey}: <b className="text-[#24283d]">{fmt(entry.value)}</b></p>)}
  </div>;
}
function SectionHeading({ eyebrow, title, subtitle }) {
  return <div className="mb-5"><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#7666cf]">{eyebrow}</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#24283d]">{title}</h2>{subtitle && <p className="mt-1 text-xs text-[#7d8498]">{subtitle}</p>}</div>;
}
function ChartBox({ children, height = 240 }) {
  return <div style={{ height }} className="w-full min-w-0">{children}</div>;
}
function Donut({ data, dataKey, nameKey }) {
  if (!data?.length) return <Empty/>;
  return <ChartBox height={220}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data} dataKey={dataKey} nameKey={nameKey} innerRadius={56} outerRadius={82} paddingAngle={2} stroke="none">{data.map((row,index)=><Cell key={row.key || row[nameKey] || index} fill={COLORS[index % COLORS.length]}/>)}</Pie><Tooltip formatter={(value,name)=>[fmt(value),name]}/></PieChart></ResponsiveContainer></ChartBox>;
}
function BarRows({ data, nameKey, valueKey, color = '#6854d9' }) {
  if (!data?.length) return <Empty/>;
  return <ChartBox height={Math.max(210, Math.min(330, data.length * 34 + 28))}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{left:8,right:12,top:4,bottom:4}}><CartesianGrid stroke="#eff0f5" horizontal={false}/><XAxis type="number" tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#8a91a3'}} allowDecimals={false}/><YAxis type="category" dataKey={nameKey} width={118} tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#626a7f'}}/><Tooltip content={<ChartTooltip/>}/><Bar dataKey={valueKey} name="Count" fill={color} radius={[0,6,6,0]} maxBarSize={16}/></BarChart></ResponsiveContainer></ChartBox>;
}
function ProgressFunnel({ items }) {
  const max = Math.max(1, ...items.map((item) => Number(item.value) || 0));
  return <div className="space-y-4">{items.map((item,index) => <div key={item.label}>
    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs"><span className="font-medium text-[#515970]">{item.label}</span><span className="font-semibold tabular-nums text-[#252a40]">{fmt(item.value)} <span className="font-normal text-[#969caf]">{item.rate == null ? '' : '· ' + pct(item.rate)}</span></span></div>
    <div className="h-3 overflow-hidden rounded-full bg-[#f0eff6]"><div className="h-full rounded-full" style={{width: (Math.max(0,Number(item.value)||0)/max*100)+'%',backgroundColor:COLORS[index % COLORS.length]}}/></div>
  </div>)}</div>;
}
function downloadCsv(insights) {
  const rows = [
    ['section','metric','value'],
    ['visitors','total',insights.overview.visitors],
    ['visitors','new',insights.overview.newVisitors],
    ['visitors','returning',insights.overview.returningVisitors],
    ['visitors','sessions',insights.overview.sessions],
    ['visitors','page_views',insights.overview.pageViews],
    ['visitors','average_session_seconds',insights.overview.avgSessionSeconds],
    ['visitors','bounce_rate',insights.overview.bounceRate],
    ...insights.countries.map((item)=>['country',item.country,item.visitors]),
    ...insights.cities.map((item)=>['city',item.city+' / '+item.country,item.visitors]),
    ...insights.sources.map((item)=>['source',item.source,item.sessions]),
    ...insights.products.map((item)=>['product_views',item.name,item.views]),
    ...insights.searches.map((item)=>['search',item.query,item.searches]),
    ...insights.wishlistAdds.map((item)=>['wishlist',item.name,item.saves]),
    ['newsletter','signups',insights.newsletter?.signups || 0],
    ['repeat_purchase','rate',insights.repeatPurchases?.repeatPurchaseRate || 0],
    ...insights.affiliates.map((item)=>['affiliate',item.code,item.purchases]),
    ...insights.bannerPerformance.map((item)=>['banner_ctr',item.bannerTitle,item.ctr]),
    ...insights.pageEngagement.map((item)=>['active_time',item.path,item.averageSeconds]),
    ...insights.buyingHours.map((item)=>['buying_hour',item.hour,item.orders]),
    ...insights.buyingDays.map((item)=>['buying_day',item.dayName,item.orders]),
    ...insights.errors.map((item)=>['error',item.type+' / '+item.path,item.count]),
  ];
  const csv = rows.map((row)=>row.map((value)=>'"'+String(value ?? '').replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const blob = new Blob([csv],{type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'afsana-analytics-'+new Date().toISOString().slice(0,10)+'.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function AnalyticsStudio() {
  const [days,setDays] = useState(30);
  const [tab,setTab] = useState('overview');
  const [campaignPlatform,setCampaignPlatform] = useState('instagram');
  const [campaignName,setCampaignName] = useState('profile-link');
  const [campaignDestination,setCampaignDestination] = useState('/shop');
  const [campaignCopyState,setCampaignCopyState] = useState('');
  const campaignUrl = useMemo(() => {
    const entered = campaignDestination.trim() || '/';
    const path = entered.startsWith('/') && !entered.startsWith('//') ? entered : '/';
    const target = new URL(path, window.location.origin);
    const platformMedium = campaignPlatform === 'youtube' ? 'video' : campaignPlatform === 'whatsapp' ? 'messaging' : campaignPlatform === 'email' ? 'email' : 'social';
    const campaignSlug = String(campaignName || '').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60) || 'afsana-campaign';
    target.searchParams.set('utm_source',campaignPlatform);
    target.searchParams.set('utm_medium',platformMedium);
    target.searchParams.set('utm_campaign',campaignSlug);
    return target.toString();
  },[campaignPlatform,campaignName,campaignDestination]);
  const copyCampaignUrl = async () => {
    try {
      await navigator.clipboard.writeText(campaignUrl);
      setCampaignCopyState('Campaign link copied.');
    } catch {
      setCampaignCopyState('Copy is unavailable in this browser. Select and copy the link above.');
    }
  };
  const {data,loading,error,reload} = useApi(()=>analyticsApi.insights(days),[days]);
  const analytics = data?.insights;
  const vitals = useMemo(()=>{
    const groups = {};
    (analytics?.vitals || []).forEach((item)=>{
      const key=item.metric;
      groups[key] ||= {metric:key,total:0,samples:0,maximum:0};
      groups[key].total += Number(item.average || 0) * Number(item.samples || 0);
      groups[key].samples += Number(item.samples || 0);
      groups[key].maximum = Math.max(groups[key].maximum,Number(item.maximum || 0));
    });
    return Object.values(groups).map((item)=>({...item,average:item.samples?item.total/item.samples:0}));
  },[analytics?.vitals]);

  const title = TAB_LIST.find((item)=>item[0]===tab)?.[1] || 'Overview';
  const overview = analytics?.overview || {};
  const funnel = analytics?.funnel || {};
  const errorsTotal = (analytics?.errors || []).reduce((sum,item)=>sum+Number(item.count||0),0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#7666cf]">AFSANA / Business intelligence</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#252940]">Analytics</h1><p className="mt-1 text-xs text-[#82899c]">Audience, behaviour, conversion and website health — separate from the main sales dashboard.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Analytics reporting range" value={days} onChange={(event)=>setDays(Number(event.target.value))} className="min-h-10 rounded-xl border border-[#dedee8] bg-white px-3 text-xs text-[#3b4056]">
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select>
          <Button type="button" variant="secondary" size="sm" onClick={reload} disabled={loading} icon={RefreshCw}>Refresh</Button>
          {analytics && <Button type="button" size="sm" onClick={()=>downloadCsv(analytics)} icon={Download}>Export CSV</Button>}
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-[#e8e7ef] bg-[#f5f4f9] p-1.5">
        {TAB_LIST.map(([key,label,Icon])=><button key={key} type="button" onClick={()=>setTab(key)} className={'inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-[11px] font-semibold transition '+(tab===key?'bg-white text-[#5143b2] shadow-sm':'text-[#777f92] hover:bg-white/70 hover:text-[#30364b]')}><Icon className="h-3.5 w-3.5"/>{label}</button>)}
      </div>

      {error && <Card><div className="flex items-center justify-between gap-4"><p className="text-sm text-rose-600">{error.message || 'Analytics could not be loaded.'}</p><Button variant="secondary" size="sm" onClick={reload}>Try again</Button></div></Card>}
      {loading && !analytics ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({length:4}).map((_,i)=><Card key={i}><div className="h-20 animate-pulse rounded-xl bg-[#f0eff8]"/></Card>)}</div> : analytics ? (
        <>
          {!analytics.hasEnoughData && <div className="rounded-2xl border border-[#dfd9fb] bg-[#f7f5ff] px-4 py-3 text-xs leading-5 text-[#5c5680]">Analytics tracking is ready. New visitor and behaviour data starts after this release is deployed; older sessions cannot be reconstructed. Live visitor counts need a fresh page visit or active heartbeat.</div>}

          {tab==='overview' && <>
            <SectionHeading eyebrow="At a glance" title="Visitor overview" subtitle={'Reporting period: last '+days+' days. Unique visitors are anonymous browser IDs, not verified people.'}/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Metric label="Unique visitors" value={fmt(overview.visitors)} detail={fmt(overview.sessions)+' sessions'} icon={Users}/>
              <Metric label="New visitors" value={fmt(overview.newVisitors)} detail={pct(overview.newShare)+' of unique browsers'} icon={Sparkles} tone="green"/>
              <Metric label="Returning visitors" value={fmt(overview.returningVisitors)} detail={pct(overview.returningShare)+' of unique browsers'} icon={RefreshCw} tone="blue"/>
              <Metric label="Average active time" value={duration(overview.avgSessionSeconds)} detail={Number(overview.avgPageViewsPerSession||0).toFixed(2)+' pages/session'} icon={Timer} tone="amber"/>
              <Metric label="Live active visitors" value={fmt(overview.activeVisitors)} detail="Active heartbeat in the last 2 minutes" icon={Activity} tone="green"/>
              <Metric label="Engaged sessions" value={pct(overview.engagementRate)} detail={fmt(overview.engagedSessions)+' engaged sessions'} icon={Zap}/>
              <Metric label="Bounce rate" value={pct(overview.bounceRate)} detail="One page and under 10 seconds active" icon={ArrowDownRight} tone="rose"/>
              <Metric label="Page views" value={fmt(overview.pageViews)} detail={fmt(overview.avgPageViewsPerSession)+' per session'} icon={Eye} tone="blue"/>
            </div>
            <div className="grid gap-4 xl:grid-cols-5">
              <Panel title="Visitor trend" subtitle="Daily sessions and page views" className="xl:col-span-3">
                {analytics.daily?.length ? <ChartBox height={275}><ResponsiveContainer width="100%" height="100%"><AreaChart data={analytics.daily} margin={{left:-18,right:8,top:10,bottom:0}}><defs><linearGradient id="afsanaSessionsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6854d9" stopOpacity={.23}/><stop offset="100%" stopColor="#6854d9" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#eff0f5" vertical={false}/><XAxis dataKey="date" tickFormatter={dateLabel} tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#8a91a3'}} minTickGap={26}/><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#8a91a3'}} width={34}/><Tooltip content={<ChartTooltip/>}/><Area type="monotone" dataKey="sessions" name="Sessions" stroke="#6854d9" strokeWidth={2.5} fill="url(#afsanaSessionsFill)"/><Area type="monotone" dataKey="pageViews" name="Page views" stroke="#16a37a" strokeWidth={2} fill="none"/></AreaChart></ResponsiveContainer></ChartBox> : <Empty/>}
              </Panel>
              <Panel title="Traffic mix" subtitle="Sessions by first known source" className="xl:col-span-2">
                <Donut data={analytics.sources} dataKey="sessions" nameKey="source"/>
                <div className="mt-2 space-y-2">{analytics.sources?.slice(0,5).map((item,index)=><div key={item.key} className="flex items-center justify-between gap-3 text-xs"><span className="flex items-center gap-2 text-[#697187]"><i className="h-2.5 w-2.5 rounded-full" style={{background:COLORS[index%COLORS.length]}}/>{item.source}</span><b className="tabular-nums text-[#31364c]">{fmt(item.sessions)} <small className="font-normal text-[#9399aa]">{pct(item.share)}</small></b></div>)}</div>
              </Panel>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="New vs returning" subtitle="Unique anonymous browsers">
                <Donut data={[{name:'New',value:overview.newVisitors},{name:'Returning',value:overview.returningVisitors}].filter((item)=>item.value>0)} dataKey="value" nameKey="name"/>
                <div className="grid grid-cols-2 gap-3 text-center"><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">New visitors</p><b className="mt-1 block text-xl text-[#30364b]">{pct(overview.newShare)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Returning</p><b className="mt-1 block text-xl text-[#30364b]">{pct(overview.returningShare)}</b></div></div>
              </Panel>
              <Panel title="Time spent per visit" subtitle="Active time only; background tabs do not count">
                <BarRows data={analytics.durationBuckets} nameKey="label" valueKey="sessions" color="#16a37a"/>
              </Panel>
            </div>
          </>}

          {tab==='visitors' && <>
            <SectionHeading eyebrow="Audience quality" title="Who visits AFSANA" subtitle="Anonymous browser IDs can differ across browsers and devices."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric label="Unique visitors" value={fmt(overview.visitors)} icon={Users}/><Metric label="New" value={fmt(overview.newVisitors)} icon={Sparkles} tone="green"/><Metric label="Returning" value={fmt(overview.returningVisitors)} icon={RefreshCw} tone="blue"/><Metric label="Average active time" value={duration(overview.avgSessionSeconds)} icon={Clock3} tone="amber"/></div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Device type" subtitle="Visitor sessions by device"><Donut data={analytics.devices} dataKey="sessions" nameKey="device"/></Panel>
              <Panel title="Operating system" subtitle="Reported browser platform"><BarRows data={analytics.operatingSystems} nameKey="os" valueKey="sessions"/></Panel>
              <Panel title="Browsers" subtitle="Browser family detected from the user agent"><BarRows data={analytics.browsers} nameKey="browser" valueKey="sessions" color="#16a37a"/></Panel>
              <Panel title="Popular visit hours" subtitle="Pakistan Standard Time"><BarRows data={(analytics.popularHours||[]).map((item)=>({...item,hour:String(item.hour).padStart(2,'0')+':00'}))} nameKey="hour" valueKey="sessions" color="#d49b35"/></Panel>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Top landing pages" subtitle="First page opened in a session"><SimpleTable columns={[{key:'path',label:'Page'},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)}]} rows={analytics.landingPages}/></Panel>
              <Panel title="Exit pages" subtitle="Last recorded page in a session"><SimpleTable columns={[{key:'path',label:'Page'},{key:'exits',label:'Exits',align:'right',render:(row)=>fmt(row.exits)}]} rows={analytics.exitPages}/></Panel>
            </div>
          </>}

          {tab==='geography' && <>
            <SectionHeading eyebrow="Audience location" title="Where visitors are located" subtitle="Country and city are approximate Cloudflare edge locations; VPNs may affect accuracy."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric label="Countries" value={fmt(analytics.countries?.length)} icon={Globe2}/><Metric label="Cities" value={fmt(analytics.cities?.length)} icon={MapPin}/><Metric label="Top country" value={analytics.countries?.[0]?.country||'—'} icon={Globe2} tone="blue"/><Metric label="Top city" value={analytics.cities?.[0]?.city||'—'} icon={MapPin} tone="green"/></div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Visitors by country" subtitle="Top countries in the selected period"><BarRows data={analytics.countries} nameKey="country" valueKey="visitors"/></Panel>
              <Panel title="Fast-growing countries" subtitle="Selected period compared with the previous equal-length period">
                <SimpleTable columns={[{key:'country',label:'Country',render:(row)=><span className="font-medium text-[#33394e]">{row.country}</span>},{key:'visitors',label:'Visitors',align:'right',render:(row)=>fmt(row.visitors)},{key:'growthPct',label:'Change',align:'right',render:(row)=>row.growthPct==null?'New':<span className={row.growthPct>=0?'text-emerald-700':'text-rose-600'}>{row.growthPct>0?'+':''}{row.growthPct}%</span>}]} rows={analytics.countryGrowth}/>
              </Panel>
            </div>
            <Panel title="Country and city detail" subtitle="Visitors, sessions and purchases attributed to each location">
              <SimpleTable columns={[{key:'city',label:'City',render:(row)=><span className="font-medium text-[#33394e]">{row.city}</span>},{key:'region',label:'Region'},{key:'country',label:'Country'},{key:'visitors',label:'Visitors',align:'right',render:(row)=>fmt(row.visitors)},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)},{key:'purchases',label:'Purchases',align:'right',render:(row)=>fmt(row.purchases)}]} rows={analytics.cities}/></Panel>
          </>}

          {tab==='behaviour' && <>
            <SectionHeading eyebrow="On-site behaviour" title="What visitors explore" subtitle="Product interest, searches, content clicks and scent preferences."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-6"><Metric label="Product view sessions" value={fmt(funnel.productViewSessions)} icon={Eye}/><Metric label="Cart sessions" value={fmt(funnel.cartSessions)} icon={Package} tone="green"/><Metric label="Wishlist saves" value={fmt((analytics.wishlistAdds||[]).reduce((sum,item)=>sum+Number(item.saves||0),0))} icon={Heart} tone="rose"/><Metric label="Newsletter signups" value={fmt(analytics.newsletter?.signups)} detail={fmt(analytics.newsletter?.uniqueVisitors)+' anonymous visitors'} icon={Sparkles} tone="green"/><Metric label="Tracked searches" value={fmt((analytics.searches||[]).reduce((sum,item)=>sum+item.searches,0))} icon={Search} tone="blue"/><Metric label="Banner & CTA clicks" value={fmt((analytics.clicks||[]).reduce((sum,item)=>sum+item.clicks,0))} icon={MousePointerClick} tone="amber"/></div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Most viewed products" subtitle="Product page interest, not sales ranking"><SimpleTable columns={[{key:'name',label:'Fragrance',render:(row)=><span className="font-medium text-[#343950]">{row.name||'Unknown product'}</span>},{key:'category',label:'Category'},{key:'views',label:'Views',align:'right',render:(row)=>fmt(row.views)},{key:'addToCart',label:'Added to cart',align:'right',render:(row)=>fmt(row.addToCart)},{key:'interestRate',label:'Interest',align:'right',render:(row)=>pct(row.interestRate)}]} rows={analytics.products}/></Panel>
              <Panel title="Product page views by fragrance" subtitle="Detail-page visits for each fragrance"><BarRows data={analytics.products.slice(0,8)} nameKey="name" valueKey="views" color="#16a37a"/></Panel>
              <Panel title="What customers search" subtitle="Top terms and searches with no result"><SimpleTable columns={[{key:'query',label:'Search term'},{key:'searches',label:'Searches',align:'right',render:(row)=>fmt(row.searches)},{key:'noResults',label:'No results',align:'right',render:(row)=>fmt(row.noResults)}]} rows={analytics.searches}/></Panel>
              <Panel title="Banner and CTA performance" subtitle="Clicks on campaign banners and calls to action"><SimpleTable columns={[{key:'label',label:'Banner / button',render:(row)=><span className="font-medium text-[#343950]">{row.label||'Untitled action'}</span>},{key:'type',label:'Type',render:(row)=>row.type==='banner_click'?'Banner':'CTA'},{key:'clicks',label:'Clicks',align:'right',render:(row)=>fmt(row.clicks)},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)}]} rows={analytics.clicks}/></Panel>
              <Panel title="Banner click-through rate" subtitle="Visible banner impressions compared with banner clicks"><SimpleTable columns={[{key:'bannerTitle',label:'Banner',render:(row)=><span className="font-medium text-[#343950]">{row.bannerTitle||'Untitled banner'}</span>},{key:'impressions',label:'Views',align:'right',render:(row)=>fmt(row.impressions)},{key:'clicks',label:'Clicks',align:'right',render:(row)=>fmt(row.clicks)},{key:'ctr',label:'CTR',align:'right',render:(row)=>pct(row.ctr)}]} rows={analytics.bannerPerformance}/></Panel>
            </div>
            <Panel title="Scent finder preferences" subtitle="Fragrance families selected after completing the AFSANA scent finder"><SimpleTable columns={[{key:'scentFamily',label:'Scent family'},{key:'visitors',label:'Completions',align:'right',render:(row)=>fmt(row.visitors)}]} rows={analytics.scentFinder}/></Panel>
            <Panel title="Most saved fragrances" subtitle="Products added to a visitor's anonymous wishlist"><SimpleTable columns={[{key:'name',label:'Fragrance',render:(row)=><span className="font-medium text-[#33394e]">{row.name||'Unknown product'}</span>},{key:'saves',label:'Wishlist saves',align:'right',render:(row)=>fmt(row.saves)}]} rows={analytics.wishlistAdds}/></Panel>
            <Panel title="Active time by page" subtitle="Time counted while the storefront tab was visible"><SimpleTable columns={[{key:'path',label:'Page'},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)},{key:'averageSeconds',label:'Avg. active time',align:'right',render:(row)=>duration(row.averageSeconds)}]} rows={analytics.pageEngagement}/></Panel>
          </>}

          {tab==='conversions' && <>
            <SectionHeading eyebrow="Shopping journey" title="From interest to purchase" subtitle="Session-level conversion funnel; purchases are recorded after a successful checkout response."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric label="Product view sessions" value={fmt(funnel.productViewSessions)} icon={Eye}/><Metric label="Added to cart" value={fmt(funnel.cartSessions)} icon={Package} tone="green"/><Metric label="Checkout started" value={fmt(funnel.checkoutSessions)} icon={Zap} tone="blue"/><Metric label="Purchase sessions" value={fmt(funnel.purchaseSessions)} icon={CheckCircle2} tone="green"/></div>
            <Panel title="Conversion funnel" subtitle="Each stage is measured by unique sessions">
              <ProgressFunnel items={[
                {label:'Viewed a product',value:funnel.productViewSessions,rate:100},
                {label:'Added to cart',value:funnel.cartSessions,rate:funnel.productToCartRate},
                {label:'Started checkout',value:funnel.checkoutSessions,rate:funnel.cartToCheckoutRate},
                {label:'Completed purchase',value:funnel.purchaseSessions,rate:funnel.checkoutToPurchaseRate},
              ]}/>
              <div className="mt-5 grid gap-3 sm:grid-cols-4"><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Product → cart</p><b className="mt-1 block text-xl text-[#30364b]">{pct(funnel.productToCartRate)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Cart abandonment</p><b className="mt-1 block text-xl text-[#30364b]">{pct(funnel.cartAbandonmentRate)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Checkout abandonment</p><b className="mt-1 block text-xl text-[#30364b]">{pct(funnel.checkoutAbandonmentRate)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Checkout → purchase</p><b className="mt-1 block text-xl text-[#30364b]">{pct(funnel.checkoutToPurchaseRate)}</b></div></div>
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2"><Panel title="Product interest" subtitle="Views and cart additions by fragrance"><SimpleTable columns={[{key:'name',label:'Fragrance'},{key:'views',label:'Views',align:'right',render:(row)=>fmt(row.views)},{key:'addToCart',label:'Cart adds',align:'right',render:(row)=>fmt(row.addToCart)},{key:'interestRate',label:'Interest',align:'right',render:(row)=>pct(row.interestRate)}]} rows={analytics.products}/></Panel><Panel title="Exit pages" subtitle="Where sessions ended before another step"><SimpleTable columns={[{key:'path',label:'Page'},{key:'exits',label:'Exits',align:'right',render:(row)=>fmt(row.exits)}]} rows={analytics.exitPages}/></Panel></div>
          </>}

          {tab==='marketing' && <>
            <SectionHeading eyebrow="Acquisition" title="Which channels bring useful visitors" subtitle="Campaign reporting requires UTM links. Revenue attribution is based on the successful purchase event in a tracked session."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Metric label="Attributed purchases" value={fmt(analytics.campaigns?.reduce((sum,item)=>sum+Number(item.purchases||0),0))} icon={ShoppingBag}/><Metric label="Campaign sessions" value={fmt(analytics.campaigns?.reduce((sum,item)=>sum+Number(item.sessions||0),0))} icon={MousePointerClick} tone="blue"/><Metric label="Tracked purchase value" value={money(analytics.campaignRevenue)} icon={TrendingUp} tone="green"/><Metric label="Campaigns identified" value={fmt(analytics.campaigns?.length)} icon={BarChart3} tone="amber"/></div>
            <div className="grid gap-4 xl:grid-cols-2"><Panel title="Traffic sources" subtitle="Sessions, page views and purchases by first known source"><SimpleTable columns={[{key:'source',label:'Source',render:(row)=><span className="font-medium text-[#33394e]">{row.source}</span>},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)},{key:'pageViews',label:'Page views',align:'right',render:(row)=>fmt(row.pageViews)},{key:'purchases',label:'Purchases',align:'right',render:(row)=>fmt(row.purchases)},{key:'purchaseRevenue',label:'Tracked value',align:'right',render:(row)=>money(row.purchaseRevenue)}]} rows={analytics.sources}/></Panel><Panel title="Campaign comparison" subtitle="UTM-tagged campaigns ranked by visits and tracked orders"><SimpleTable columns={[{key:'campaign',label:'Campaign',render:(row)=><span className="font-medium text-[#33394e]">{row.campaign}</span>},{key:'source',label:'Source'},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)},{key:'purchases',label:'Purchases',align:'right',render:(row)=>fmt(row.purchases)},{key:'conversionRate',label:'Conversion',align:'right',render:(row)=>pct(row.conversionRate)},{key:'purchaseRevenue',label:'Tracked value',align:'right',render:(row)=>money(row.purchaseRevenue)}]} rows={analytics.campaigns}/></Panel></div>
            <Panel title="Create a trackable campaign link" subtitle="Make a separate link for Instagram, TikTok, YouTube, Facebook, WhatsApp or an email campaign. Use the same campaign name wherever you publish it.">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-[#555d73]">Platform</span><select value={campaignPlatform} onChange={(event)=>{setCampaignPlatform(event.target.value);setCampaignCopyState('');}} className="min-h-10 w-full rounded-xl border border-[#dedee8] bg-white px-3 text-xs text-[#343950]"><option value="instagram">Instagram</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="facebook">Facebook</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select></label>
                <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-[#555d73]">Campaign name</span><input value={campaignName} onChange={(event)=>{setCampaignName(event.target.value);setCampaignCopyState('');}} placeholder="winter-launch" className="min-h-10 w-full rounded-xl border border-[#dedee8] bg-white px-3 text-xs text-[#343950]"/></label>
                <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-[#555d73]">Landing page</span><input value={campaignDestination} onChange={(event)=>{setCampaignDestination(event.target.value);setCampaignCopyState('');}} placeholder="/shop" className="min-h-10 w-full rounded-xl border border-[#dedee8] bg-white px-3 text-xs text-[#343950]"/></label>
                <div className="flex items-end"><Button type="button" onClick={copyCampaignUrl} icon={Copy} className="w-full">Copy campaign link</Button></div>
              </div>
              <div className="mt-3 break-all rounded-xl border border-[#e9e8f0] bg-[#f8f7fc] p-3 font-mono text-[10px] leading-5 text-[#615a86]">{campaignUrl}</div>
              {campaignCopyState && <p role="status" className="mt-2 text-xs text-emerald-700">{campaignCopyState}</p>}
            </Panel>
            <Panel title="Affiliate performance" subtitle="Uses the referral code stored in the visitor's first-party session"><SimpleTable columns={[{key:'code',label:'Affiliate code',render:(row)=><span className="font-medium text-[#33394e]">{row.code}</span>},{key:'visitors',label:'Visitors',align:'right',render:(row)=>fmt(row.visitors)},{key:'purchases',label:'Purchases',align:'right',render:(row)=>fmt(row.purchases)},{key:'conversionRate',label:'Conversion',align:'right',render:(row)=>pct(row.conversionRate)},{key:'purchaseRevenue',label:'Tracked value',align:'right',render:(row)=>money(row.purchaseRevenue)}]} rows={analytics.affiliates}/></Panel>
          </>}

          {tab==='performance' && <>
            <SectionHeading eyebrow="Technical health" title="Website performance and reliability" subtitle="Real-user metrics from supported browsers, client-side errors and scheduled Cloudflare asset/database health checks."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
              {['LCP','INP','CLS','TTFB','FCP','LOAD'].map((metric)=>{
                const item=vitals.find((row)=>row.metric===metric);
                const value=item? (metric==='CLS'?Number(item.average).toFixed(3):Math.round(item.average)+' ms'):'—';
                const detail=item?fmt(item.samples)+' samples':'Waiting for samples';
                return <Metric key={metric} label={metric==='LOAD'?'Page load':metric} value={value} detail={detail} icon={Gauge} tone={metric==='CLS'?'green':'purple'}/>;
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Metric label="Client errors" value={fmt(errorsTotal)} detail="All captured browser-side failures" icon={AlertTriangle} tone="rose"/>
              <Metric label="API failures" value={fmt(analytics.errors.filter((item)=>item.type==='api_error').reduce((sum,item)=>sum+Number(item.count||0),0))} detail="Failed storefront API requests" icon={Zap} tone="rose"/>
              <Metric label="API failure rate" value={analytics.apiHealth?.failureRate==null?'—':pct(analytics.apiHealth.failureRate)} detail={fmt(analytics.apiHealth?.failures)+' failures / '+fmt(analytics.apiHealth?.requests)+' measured requests'} icon={Activity} tone="rose"/>
              <Metric label="Image failures" value={fmt(analytics.errors.filter((item)=>item.type==='image_error').reduce((sum,item)=>sum+Number(item.count||0),0))} detail="Images that did not load" icon={Eye} tone="amber"/>
              <Metric label="404 page visits" value={fmt(analytics.errors.filter((item)=>item.type==='not_found').reduce((sum,item)=>sum+Number(item.count||0),0))} detail="Missing storefront routes" icon={Search} tone="amber"/>
              <Metric label="Checkout errors" value={fmt(analytics.errors.filter((item)=>item.type==='checkout_error').reduce((sum,item)=>sum+Number(item.count||0),0))} detail="Failed checkout attempts" icon={ShieldCheck} tone="rose"/>
              <Metric label="Observed availability" value={analytics.availability?.uptimePercent==null?'—':Number(analytics.availability.uptimePercent).toFixed(2)+'%'} detail={fmt(analytics.availability?.passed)+' / '+fmt(analytics.availability?.checks)+' scheduled checks passed'} icon={ShieldCheck} tone="green"/>
              <Metric label="Avg. health check" value={Math.round(analytics.availability?.averageResponseMs||0)+' ms'} detail="Static asset + MongoDB health" icon={Timer} tone="blue"/>
              <Metric label="Last health check" value={analytics.availability?.lastCheckAt?new Date(analytics.availability.lastCheckAt).toLocaleTimeString():'—'} detail="Scheduled every 15 minutes" icon={Clock3}/>
            </div>
            <div className="grid gap-4 xl:grid-cols-2"><Panel className="xl:col-span-2" title="Errors by page" subtitle="Page + API route, safe error category and HTTP status; request bodies and personal details are not collected"><SimpleTable columns={[{key:'type',label:'Type'},{key:'path',label:'Page'},{key:'apiPath',label:'API route',render:(row)=>String(row.apiPath||'—').slice(0,52)},{key:'errorType',label:'Error code',render:(row)=>String(row.errorType||'—').slice(0,42)},{key:'status',label:'HTTP',align:'right'},{key:'message',label:'Message',render:(row)=>String(row.message||'—').slice(0,58)},{key:'count',label:'Count',align:'right',render:(row)=>fmt(row.count)}]} rows={analytics.errors.slice(0,30)}/></Panel><Panel title="Slowest recorded pages" subtitle="Largest Contentful Paint and full-load time by page and device"><SimpleTable columns={[{key:'metric',label:'Metric'},{key:'path',label:'Page'},{key:'device',label:'Device'},{key:'average',label:'Average',align:'right',render:(row)=>row.metric==='CLS'?Number(row.average).toFixed(3):Math.round(row.average)+' ms'},{key:'samples',label:'Samples',align:'right',render:(row)=>fmt(row.samples)}]} rows={analytics.vitals.filter((item)=>['LCP','LOAD'].includes(item.metric)).sort((a,b)=>Number(b.average)-Number(a.average)).slice(0,12)}/></Panel></div>
            <p className="text-[10px] leading-5 text-[#8a91a3]">Core Web Vitals are measured in supported real browsers; the scheduled availability figure checks the static asset binding and MongoDB health from the Worker. It is not a third-party external uptime SLA.</p>
          </>}

          {tab==='intelligence' && <>
            <SectionHeading eyebrow="Customer intelligence" title="Patterns and opportunities" subtitle="Behaviour-based insights. These are directional signals, not guaranteed forecasts."/>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <Metric label="Repeat purchase rate" value={pct(analytics.repeatPurchases?.repeatPurchaseRate)} detail={fmt(analytics.repeatPurchases?.repeatPurchasers)+' of '+fmt(analytics.repeatPurchases?.purchasers)+' anonymous purchasers returned'} icon={RefreshCw} tone="green"/>
              <Metric label="Repeat purchasers" value={fmt(analytics.repeatPurchases?.repeatPurchasers)} detail={fmt(analytics.repeatPurchases?.orderEvents)+' total tracked purchase events'} icon={Users} tone="blue"/>
              <Metric label="Newsletter signups" value={fmt(analytics.newsletter?.signups)} detail="New subscriptions in selected period" icon={Sparkles}/>
              <Metric label="Affiliate codes" value={fmt(analytics.affiliates?.length)} detail="Codes with tracked activity" icon={Heart} tone="amber"/>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Most common customer journeys" subtitle="Top page sequences recorded within sessions"><SimpleTable columns={[{key:'steps',label:'Journey',render:(row)=><span className="font-medium text-[#33394e]">{row.steps?.join(' → ')||'—'}</span>},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)}]} rows={analytics.journeys}/></Panel>
              <Panel title="Visitor retention groups" subtitle="Anonymous browsers grouped by number of visits in this period"><Donut data={analytics.retention} dataKey="visitors" nameKey="segment"/><SimpleTable columns={[{key:'segment',label:'Visits'},{key:'visitors',label:'Browsers',align:'right',render:(row)=>fmt(row.visitors)}]} rows={analytics.retention}/></Panel>
              <Panel title="Products explored together" subtitle="Co-viewed or co-purchased in the same anonymous session"><SimpleTable columns={[{key:'pair',label:'Product combination',render:(row)=><span className="font-medium text-[#33394e]">{row.pair}</span>},{key:'sessions',label:'Sessions',align:'right',render:(row)=>fmt(row.sessions)}]} rows={analytics.bundles}/></Panel>
              <Panel title="Coupon usage" subtitle="Coupon codes present on successful tracked purchases"><SimpleTable columns={[{key:'coupon',label:'Coupon'},{key:'uses',label:'Uses',align:'right',render:(row)=>fmt(row.uses)},{key:'revenue',label:'Tracked value',align:'right',render:(row)=>money(row.revenue)}]} rows={analytics.coupons}/></Panel>

              <Panel title="City-wise purchases and tracked value" subtitle="City entered at checkout; revenue is attributed after the order success event"><SimpleTable columns={[{key:'city',label:'City'},{key:'country',label:'Country'},{key:'orders',label:'Purchases',align:'right',render:(row)=>fmt(row.orders)},{key:'revenue',label:'Tracked value',align:'right',render:(row)=>money(row.revenue)}]} rows={analytics.citySales}/></Panel>
              <Panel title="Demand direction" subtitle="Product interest in the selected period, not an inventory forecast"><div className="rounded-xl bg-[#f6f5fb] p-4"><p className="text-[10px] text-[#858da0]">Overall visitor trend</p><b className="mt-1 block text-2xl capitalize text-[#30364b]">{String(analytics.demandTrend?.direction||'not enough data').replaceAll('_',' ')}</b><p className="mt-2 text-xs text-[#7d8498]">{fmt(analytics.demandTrend?.viewsInPeriod)} product views recorded.</p></div><p className="mt-3 text-[10px] leading-5 text-[#8a91a3]">Use product views and add-to-cart trends alongside stock levels before deciding quantities.</p></Panel>
              <Panel title="Popular buying hours" subtitle="Orders by Pakistan Standard Time">
                <BarRows data={(analytics.buyingHours||[]).map((item)=>({...item,label:String(item.hour).padStart(2,'0')+':00'}))} nameKey="label" valueKey="orders" color="#d49b35"/>
              </Panel>
              <Panel title="Popular buying days" subtitle="Orders by day of week">
                <BarRows data={analytics.buyingDays||[]} nameKey="dayName" valueKey="orders" color="#16a37a"/>
              </Panel>
            </div>
            <Panel title="Business summary" subtitle="Automatically generated observations from the recorded data"><ul className="space-y-3">{analytics.businessSummary?.map((line,index)=><li key={index} className="flex gap-3 text-xs leading-6 text-[#5e6579]"><span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#f0effa] text-[#6854d9]">{index+1}</span>{line}</li>)}</ul></Panel>
          </>}

          {tab==='reports' && <>
            <SectionHeading eyebrow="Review and respond" title="Reports and alerts" subtitle="Threshold-based alerts and selected-period performance summaries."/>
            <div className="grid gap-4 xl:grid-cols-2">
              <Panel title="Automatic alerts" subtitle="Alerts appear when a threshold is crossed">
                {analytics.alerts?.length ? <div className="space-y-3">{analytics.alerts.map((alert,index)=><div key={alert.type} className={'flex gap-3 rounded-xl border p-3 '+(alert.severity==='critical'?'border-rose-200 bg-rose-50':alert.severity==='warning'?'border-amber-200 bg-amber-50':'border-[#e4e1f3] bg-[#f8f7fc]')}><span className="mt-0.5">{alert.severity==='critical'?<AlertTriangle className="h-4 w-4 text-rose-600"/>:alert.severity==='warning'?<AlertTriangle className="h-4 w-4 text-amber-600"/>:<Activity className="h-4 w-4 text-[#6854d9]"/>}</span><div><p className="text-xs font-semibold text-[#30364b]">{alert.title}</p><p className="mt-1 text-[11px] leading-5 text-[#737b8e]">{alert.detail}</p></div></div>)}</div> : <div className="flex items-center gap-3 rounded-xl bg-[#edf8f1] p-4 text-xs text-[#28744f]"><CheckCircle2 className="h-5 w-5"/>No threshold alerts for this selected period.</div>}
              </Panel>
              <Panel title="Weekly performance" subtitle="Most recent seven days in the reporting data">
                <div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Sessions</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.weekly?.sessions)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Page views</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.weekly?.pageViews)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Purchases</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.weekly?.purchases)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Tracked purchase value</p><b className="mt-1 block text-lg text-[#30364b]">{money(analytics.reports?.weekly?.purchaseRevenue)}</b></div></div>
              </Panel>
              <Panel title="Monthly business report" subtitle="Fixed last 30 days, independently of the date filter">
                <div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Unique visitors</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.monthly?.visitors)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Sessions</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.monthly?.sessions)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Attributed purchases</p><b className="mt-1 block text-xl text-[#30364b]">{fmt(analytics.reports?.monthly?.purchases)}</b></div><div className="rounded-xl bg-[#f6f5fb] p-3"><p className="text-[10px] text-[#858da0]">Purchase conversion</p><b className="mt-1 block text-xl text-[#30364b]">{pct(analytics.reports?.monthly?.conversionRate)}</b></div></div>
              </Panel>
              <Panel title="Export your report" subtitle="Download the selected period as a CSV that opens in Excel">
                <p className="text-xs leading-6 text-[#737b8e]">The export includes visitor counts, locations, traffic sources, product interest, search terms and error summaries.</p><Button className="mt-4" size="sm" icon={Download} onClick={()=>downloadCsv(analytics)}>Download CSV report</Button>
              </Panel>
            </div>
          </>}
          <p className="text-[10px] leading-5 text-[#9299aa]">Analytics uses anonymous first-party visitor references. Country/city are approximate edge-derived locations; no IP address, exact GPS or customer contact details are stored in this analytics report.</p>
        </>
      ) : null}
    </div>
  );
}
