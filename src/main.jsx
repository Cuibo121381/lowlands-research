import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { configured, watchSession, signIn, signOut, loadProgress, saveProgress } from "./account.js";
import "./styles.css";

const stages = { none: "未设置", preparing: "准备申请", applied: "已投递", interview: "面试中", closed: "已结束" };
const types = { all: "全部类型", phd: "博士", postdoc: "博士后" };
const defaults = { query: "", kind: "all", city: "", institution: "", deadline: "", stage: "", order: "newest" };
const dateInNL = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" });
const pageSize = 15;
const baseUrl = import.meta.env.BASE_URL;

function dateKey(value) {
  if (typeof value !== "string" || !value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateInNL.format(date);
}

function safeLink(value) {
  try {
    const parsed = new URL(value);
    return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : "";
  } catch {
    return "";
  }
}

function isOpen(job, today) {
  return !job.closed && job.status !== "closed" && (!dateKey(job.deadline) || dateKey(job.deadline) >= today);
}

function initialFilters() {
  const search = new URLSearchParams(window.location.search);
  const filter = { ...defaults };
  for (const key of Object.keys(filter)) if (search.has(key)) filter[key] = search.get(key);
  if (!Object.hasOwn(types, filter.kind)) filter.kind = "all";
  if (!["newest", "deadline", "institution"].includes(filter.order)) filter.order = "newest";
  if (!["", "7", "30", "unknown"].includes(filter.deadline)) filter.deadline = "";
  if (filter.stage && !Object.hasOwn(stages, filter.stage) && filter.stage !== "saved") filter.stage = "";
  return filter;
}

function normalize(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function icon(name) {
  return <span aria-hidden="true" className={"icon icon-" + name} />;
}

function Brand() {
  return <span className="brand"><img src={baseUrl + "favicon.ico.svg"} alt="" width="39" height="39" /><span>低地研职<small lang="en">LOWLANDS RESEARCH</small></span></span>;
}

function Canal() {
  return <div className="canal" aria-hidden="true">
    <div className="sky-line sky-a"></div><div className="sky-line sky-b"></div><div className="sun"></div>
    <div className="buildings">{["steps", "gable", "flat", "bell", "gable", "steps"].map((roof, i) =>
      <div key={i} className={"house h" + i + " " + roof}><div className="windows">{[0, 1, 2, 3, 4, 5].map(n => <i key={n} />)}</div></div>)}</div>
    <div className="water"><i /><i /><i /></div>
  </div>;
}

function LoginDialog({ target, close }) {
  const dialog = useRef(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  async function login() {
    setError("");
    setWorking(true);
    try { await signIn(); }
    catch { setError("登录服务暂时无法连接，请稍后重试。"); setWorking(false); }
  }
  return <dialog ref={dialog} className="dialog" aria-labelledby="login-title" onCancel={close} onClick={event => { if (event.target === dialog.current) close(); }}>
    <div className="dialog-inner">
      <button className="close-dialog" onClick={close} aria-label="关闭登录窗口">{icon("clear")}</button>
      <Brand />
      <h2 id="login-title">登录低地研职</h2>
      <p>{target || "在手机和电脑上查看收藏的岗位和申请进度。"}</p>
      {configured
        ? <button className="primary login-google" disabled={working} onClick={login}>{working ? "正在前往 Google…" : "使用 Google 登录"}</button>
        : <p className="notice">网站尚未接入登录服务。你可以继续搜索公开岗位、前往学校官网申请。</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  </dialog>;
}

function FilterSelect({ label, name, value, change, options }) {
  return <label className="filter-select">
    <span>{label}</span>
    <span className="select-wrap"><select value={value} name={name} onChange={event => change(name, event.target.value)}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select></span>
  </label>;
}

function JobCard({ job, record, mine, today, available, busy, signedIn, update, askLogin }) {
  const [expanded, setExpanded] = useState(false);
  const days = job.deadline ? (Date.parse(dateKey(job.deadline)) - Date.parse(today)) / 86400000 : null;
  const stage = record?.status || "none";
  const saved = !!record?.saved;
  const url = safeLink(job.url);
  const statusSelect = <label className="stage-label">申请进度
    <span className="select-wrap"><select aria-label={"申请进度：" + job.title} value={stage} disabled={busy} onChange={event => update(job, { saved, status: event.target.value })}>
      {Object.entries(stages).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
    </select></span>
  </label>;
  return <article className="job-card">
    <div className="job-top">
      <div className="job-tags">
        <span lang="en" className={"type-tag " + (job.kind === "postdoc" ? "postdoc" : "phd")}>{job.kind === "postdoc" ? "Postdoc" : "PhD"}</span>
        {mine && !available && <span className="muted-tag">{isOpen(job, today) ? "已归档" : "已截止"}</span>}
        {stage !== "none" && <span className="stage-tag">{stages[stage]}</span>}
      </div>
      <button className={"bookmark " + (saved ? "bookmarked" : "")} type="button" aria-label={(saved ? "取消收藏：" : "收藏：") + job.title} title={saved ? "取消收藏" : "收藏岗位"} aria-pressed={saved} disabled={busy} onClick={() => signedIn ? update(job, { saved: !saved, status: stage }) : askLogin("登录后即可收藏这个岗位，并在其他设备上查看。")}>{icon("bookmark")}</button>
    </div>
    <h3 lang="en">{url ? <a href={url} target="_blank" rel="noopener noreferrer">{job.title}</a> : job.title}</h3>
    <div className="institution-line"><span>{icon("institution")}{job.institution}</span>{job.city && <span>{icon("pin")}{job.city}</span>}</div>
    <div className="job-footer">
      <span className={"deadline " + (days !== null && days >= 0 && days <= 7 ? "soon" : "")}>{icon("calendar")}{job.deadline ? <><span>截止</span> <time dateTime={dateKey(job.deadline)}>{dateKey(job.deadline)}</time></> : "截止日期见官网"}</span>
      <button className="text-button details-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? "收起详情" : "岗位详情"}{icon(expanded ? "up" : "down")}</button>
    </div>
    {(expanded || mine) && <div className="job-details">
      {expanded && <><dl>
        <div><dt>信息来源</dt><dd>{job.source || job.institution}</dd></div>
        <div><dt>首次收录</dt><dd>{dateKey(job.first_seen) || "未记录"}</dd></div>
        <div><dt>最近核实</dt><dd>{dateKey(job.last_verified) || "未记录"}</dd></div>
      </dl></>}
      <div className="detail-actions">
        {signedIn ? statusSelect : <button className="secondary" type="button" onClick={() => askLogin("登录后即可记录这个岗位的申请进度。")}>记录申请进度</button>}
        {url && <a className="official-link" href={url} target="_blank" rel="noopener noreferrer">查看官网</a>}
      </div>
    </div>}
  </article>;
}

function App() {
  const [view, setView] = useState(() => new URLSearchParams(location.search).get("view") === "mine" ? "mine" : "jobs");
  const [filters, setFilters] = useState(initialFilters);
  const [data, setData] = useState(null);
  const [dataError, setDataError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!configured);
  const [records, setRecords] = useState({});
  const [accountState, setAccountState] = useState("idle");
  const [accountReload, setAccountReload] = useState(0);
  const [busy, setBusy] = useState(new Set());
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [login, setLogin] = useState(null);
  const [mobileFilters, setMobileFilters] = useState(false);
  const [page, setPage] = useState(1);
  const [today, setToday] = useState(() => dateInNL.format(new Date()));
  const accountRef = useRef("");
  const pending = useRef(new Set());
  const mine = view === "mine";
  const userId = session?.user?.id || "";
  const showLogin = text => setLogin(text || "");

  useEffect(() => {
    const controller = new AbortController();
    setDataError(false);
    fetch(baseUrl + "data/jobs.json", { signal: controller.signal, cache: "no-cache" }).then(response => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(value => {
      if (!Array.isArray(value.jobs)) throw new Error();
      setData(value);
    }).catch(() => { if (!controller.signal.aborted) setDataError(true); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!configured) return;
    return watchSession(value => {
      const nextId = value?.user?.id || "";
      if (accountRef.current !== nextId) {
        setRecords({});
        setMessage("");
        pending.current.clear();
        setBusy(new Set());
        setAccountState(nextId ? "loading" : "idle");
      }
      accountRef.current = nextId;
      setSession(value);
      setAuthReady(true);
      if (value) setLogin(null);
    });
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setAccountState("loading");
    loadProgress().then(rows => {
      if (active && accountRef.current === userId) {
        setRecords(Object.fromEntries(rows.map(row => [row.job_id, row])));
        setAccountState("ready");
      }
    }).catch(() => { if (active) setAccountState("error"); });
    return () => { active = false; };
  }, [userId, accountReload]);

  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(filters)) {
      if (value && value !== defaults[key]) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (mine) url.searchParams.set("view", "mine");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
    setPage(1);
  }, [filters, mine]);

  useEffect(() => {
    const refreshDate = () => setToday(dateInNL.format(new Date()));
    const timer = window.setInterval(refreshDate, 60000);
    window.addEventListener("focus", refreshDate);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshDate); };
  }, []);

  const catalog = useMemo(() => new Map((data?.jobs || []).filter(job => job?.id && job.title).map(job => [job.id, job])), [data]);
  const open = useMemo(() => Array.from(catalog.values()).filter(job => isOpen(job, today)), [catalog, today]);
  const tracked = useMemo(() => Object.values(records).map(row => catalog.get(row.job_id) || row.job_snapshot).filter(job => job?.id), [records, catalog]);
  const sourceJobs = mine ? tracked : open;
  const institutions = [...new Set(sourceJobs.map(job => job.institution).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cities = [...new Set(sourceJobs.map(job => job.city).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const within = filters.deadline === "7" || filters.deadline === "30" ? Number(filters.deadline) : null;
  const filtered = useMemo(() => {
    const tokens = normalize(filters.query).trim().split(/\s+/).filter(Boolean);
    return sourceJobs.filter(job => {
      if (filters.kind !== "all" && job.kind !== filters.kind) return false;
      if (filters.city && job.city !== filters.city) return false;
      if (filters.institution && job.institution !== filters.institution) return false;
      if (filters.deadline === "unknown" && job.deadline) return false;
      if (within !== null) {
        const days = (Date.parse(dateKey(job.deadline)) - Date.parse(today)) / 86400000;
        if (!Number.isFinite(days) || days < 0 || days > within) return false;
      }
      if (mine && filters.stage === "saved" && !records[job.id]?.saved) return false;
      if (mine && filters.stage && filters.stage !== "saved" && (records[job.id]?.status || "none") !== filters.stage) return false;
      const content = normalize([job.title, job.institution, job.city, job.field, job.kind, types[job.kind]].join(" "));
      return tokens.every(token => content.includes(token));
    }).sort((a, b) => {
      if (filters.order === "deadline") {
        const diff = (dateKey(a.deadline) || "9999").localeCompare(dateKey(b.deadline) || "9999");
        if (diff) return diff;
      }
      if (filters.order === "institution") {
        const diff = a.institution.localeCompare(b.institution);
        if (diff) return diff;
      }
      return (b.first_seen || "").localeCompare(a.first_seen || "") || a.title.localeCompare(b.title);
    });
  }, [sourceJobs, today, filters, within, records, mine]);
  const hasFilters = Object.keys(defaults).some(key => key !== "order" && (mine || key !== "stage") && filters[key] !== defaults[key]);
  const filterCount = ["city", "institution", "deadline", "kind", ...(mine ? ["stage"] : [])].filter(key => filters[key] !== defaults[key]).length;
  const canList = !mine || (!!userId && accountState === "ready");

  function change(key, value) { setFilters(current => ({ ...current, [key]: value })); }
  function switchView(next) {
    if (next === view) return;
    setView(next);
    setFilters({ ...defaults });
    setMobileFilters(false);
    setMessage("");
  }
  async function update(job, next) {
    const actor = accountRef.current;
    if (!actor) return showLogin("登录后即可保存申请记录。");
    if (pending.current.has(job.id) || accountState !== "ready") return;
    pending.current.add(job.id);
    setBusy(new Set(pending.current));
    setMessage("");
    try {
      await saveProgress(job, next);
      if (accountRef.current !== actor) return;
      setRecords(previous => {
        const copy = { ...previous };
        if (!next.saved && next.status === "none") delete copy[job.id];
        else copy[job.id] = { job_id: job.id, job_snapshot: job, ...next };
        return copy;
      });
      setMessage("已更新个人记录。");
    } catch {
      if (accountRef.current === actor) setMessage("保存失败，请检查网络或重新登录后再试。");
    } finally {
      if (accountRef.current === actor) {
        pending.current.delete(job.id);
        setBusy(new Set(pending.current));
      }
    }
  }
  async function logout() {
    setLogoutBusy(true);
    try { await signOut(); }
    catch { setMessage("退出失败，请重试。"); }
    finally { setLogoutBusy(false); }
  }
  const showFeed = !mine || (authReady && !!userId);
  const loading = mine ? (!authReady || accountState === "loading") : (!data && !dataError);
  const menuOptions = (label, values, selected) => [["", label], ...[...new Set([...values, ...(selected ? [selected] : [])])].map(value => [value, value])];
  return <>
    <a className="skip" href="#results">跳至岗位列表</a>
    <header className="site-header"><div className="shell head-inner">
      <a className="brand-link" href={baseUrl} aria-label="低地研职首页" onClick={e => { if (!e.ctrlKey && !e.metaKey) { e.preventDefault(); switchView("jobs"); setFilters({ ...defaults }); } }}><Brand /></a>
      <nav aria-label="主导航"><button className={mine ? "" : "nav-active"} aria-current={mine ? undefined : "page"} onClick={() => switchView("jobs")}>岗位搜索</button><button className={mine ? "nav-active" : ""} aria-current={mine ? "page" : undefined} onClick={() => switchView("mine")}>我的追踪</button></nav>
      {userId ? <button className="header-login" disabled={logoutBusy} title={session?.user?.email || undefined} onClick={logout}>{icon("person")}退出登录</button> : <button className="header-login" onClick={() => showLogin("")}>{icon("person")}登录</button>}
    </div></header>
    <main className="shell">
      <section className="hero" aria-labelledby="page-title">
        <div className="hero-copy">
          <span className="region"><span className="flag" aria-hidden="true" />{mine ? "个人申请记录" : "荷兰 · Netherlands"}{!mine && dateKey(data?.updated_at) && <span className="last-update">更新于 <time dateTime={dateKey(data.updated_at)}>{dateKey(data.updated_at)}</time></span>}</span>
          <h1 id="page-title">{mine ? "我的岗位追踪" : "荷兰研究岗位"}</h1>
          <p>{mine ? "收藏关注的职位，记录每一步申请进展。" : "探索荷兰高校与研究机构的博士、博士后机会。"}</p>
        </div><Canal />
      </section>
      <div className="workspace">
        {showFeed && <aside className={"filters " + (mobileFilters ? "expanded" : "")} aria-label="岗位筛选">
          <div className="filter-head"><h2>{icon("filter")}筛选条件{filterCount > 0 && <span className="filter-n">{filterCount}</span>}</h2>
            {hasFilters && <button className="reset" onClick={() => setFilters({ ...defaults })}>重置</button>}
            <button className="filter-mobile-toggle" aria-expanded={mobileFilters} aria-controls="filter-options" onClick={() => setMobileFilters(!mobileFilters)}>{mobileFilters ? "收起" : "展开"}{icon(mobileFilters ? "up" : "down")}</button>
          </div>
          <div className="filter-body" id="filter-options">
            <fieldset className="type-options"><legend>岗位类型</legend>
              {Object.entries(types).map(([key, label]) => <label key={key} className={filters.kind === key ? "chosen" : ""}><input type="radio" name="kind" value={key} checked={filters.kind === key} onChange={() => change("kind", key)} /><span>{label}{key === "phd" ? " PhD" : key === "postdoc" ? " Postdoc" : ""}</span><small>{key === "all" ? sourceJobs.length : sourceJobs.filter(job => job.kind === key).length}</small></label>)}
            </fieldset>
            <FilterSelect label="所在城市" name="city" value={filters.city} change={change} options={menuOptions("全部城市", cities, filters.city)} />
            <FilterSelect label="招聘机构" name="institution" value={filters.institution} change={change} options={menuOptions("全部机构", institutions, filters.institution)} />
            <FilterSelect label="申请截止" name="deadline" value={filters.deadline} change={change} options={[["", "不限时间"], ["7", "未来 7 天内"], ["30", "未来 30 天内"], ["unknown", "日期待确认"]]} />
            {mine && <FilterSelect label="追踪状态" name="stage" value={filters.stage} change={change} options={[["", "全部记录"], ["saved", "已收藏"], ...Object.entries(stages)]} />}
          </div>
        </aside>}
        <section className={"results " + (showFeed ? "" : "full-width")} id="results" aria-label={mine ? "追踪记录" : "岗位搜索结果"}>
          {showFeed && <><form role="search" className="search-box" onSubmit={event => event.preventDefault()}>
            {icon("search")}<input aria-label="搜索岗位、研究方向或机构" type="search" placeholder="搜索岗位、研究方向或机构…" value={filters.query} onChange={event => change("query", event.target.value)} />
            {filters.query && <button type="button" className="search-clear" aria-label="清空搜索" onClick={() => change("query", "")}>{icon("clear")}</button>}
          </form>
          <div className="results-head"><h2>{mine ? "追踪记录" : "开放岗位"}{canList && data && <span className="count">{filtered.length}</span>}</h2>
            <label className="sort-label"><span>排序</span><span className="select-wrap"><select aria-label="岗位排序" value={filters.order} onChange={event => change("order", event.target.value)}><option value="newest">最近收录</option><option value="deadline">最早截止</option><option value="institution">机构名称</option></select></span></label>
          </div></>}
          {dataError && <div className="notice" role="alert">公开岗位数据暂时无法读取。 <button className="inline" onClick={() => setRefresh(n => n + 1)}>重新加载</button></div>}
          {data?.sources?.some(source => ["error", "failed", "stale", "partial"].includes(source.status)) && <p className="notice">部分来源尚未刷新，岗位详情中可查看最近核实日期。</p>}
          {userId && accountState === "error" && <div className="notice" role="alert">个人记录读取失败。 <button className="inline" onClick={() => setAccountReload(n => n + 1)}>重试</button></div>}
          {message && <div className="message" role="status"><span>{message}</span><button type="button" aria-label="关闭消息" onClick={() => setMessage("")}>{icon("clear")}</button></div>}
          {loading && <div className="empty" role="status"><p>正在读取{mine ? "个人记录" : "岗位"}…</p></div>}
          {mine && authReady && !userId && <div className="empty signin-empty"><span className="empty-mark">{icon("bookmark")}</span><h2>登录查看我的追踪</h2><p>同一账号可以在不同设备上查看收藏和申请进度。</p><button className="primary" onClick={() => showLogin("")}>登录</button></div>}
          {canList && !loading && (mine || data) && <>
            {filtered.length === 0 ? <div className="empty"><h2>{hasFilters ? "没有匹配的岗位" : mine ? "还没有追踪记录" : "暂无开放岗位"}</h2><p>{hasFilters ? "试试其他关键词，或调整筛选条件。" : mine ? "在岗位卡片上点收藏，或在详情中设置申请进度。" : "新的职位收录后会出现在这里。"}</p>{hasFilters ? <button className="secondary" onClick={() => setFilters({ ...defaults })}>清除筛选</button> : mine ? <button className="secondary" onClick={() => switchView("jobs")}>浏览开放岗位</button> : null}</div> :
              <div className="job-list">{filtered.slice(0, page * pageSize).map(job => <JobCard key={job.id} job={job} record={records[job.id]} mine={mine} today={today} available={catalog.has(job.id) && isOpen(job, today)} busy={busy.has(job.id) || (!!userId && accountState !== "ready")} signedIn={!!userId} update={update} askLogin={showLogin} />)}</div>}
            {filtered.length > page * pageSize && <button className="load-more secondary" onClick={() => setPage(n => n + 1)}>查看更多岗位（剩余 {filtered.length - page * pageSize}）</button>}
          </>}
        </section>
      </div>
    </main>
    <footer className="site-footer"><div className="shell"><span>低地研职 <span lang="en">/ Lowlands Research</span></span>
      {data?.sources?.length > 0 && <details className="source-list">
        <summary>数据来源（{data.sources.length}）{data.sources.some(source => source.status === "error") && " · 部分更新延迟"}</summary>
        <ul>{data.sources.map(source => <li key={source.url || source.name}>
          {safeLink(source.url) ? <a href={safeLink(source.url)} target="_blank" rel="noopener noreferrer">{source.name}</a> : source.name}
          {source.status === "error" && " · 暂时使用上次核实的数据"}
        </li>)}</ul>
      </details>}
    </div></footer>
    {login !== null && <LoginDialog target={login} close={() => setLogin(null)} />}
  </>;
}

createRoot(document.getElementById("root")).render(<App />);
