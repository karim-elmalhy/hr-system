/* Masar v2 tests: frontend logic (DOM-stubbed) + Apps Script backend (service-stubbed).
   Run: node tests/masar-v2.test.js  (from masar-v2/) */
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0; const failures = [];
function ok(cond, name){ if(cond){ pass++; } else { fail++; failures.push(name); console.log("FAIL:", name); } }
function eq(a,b,name){ ok(a===b, name+" (got "+JSON.stringify(a)+", want "+JSON.stringify(b)+")"); }

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root,"masar","index.html"),"utf8");
const applyHtml = fs.readFileSync(path.join(root,"masar","apply.html"),"utf8");
ok(applyHtml.includes("MASAR_FORCE_APPLY"), "apply.html forces apply route");
eq(applyHtml.replace("\n<script>window.MASAR_FORCE_APPLY = true;</script>",""), html, "apply.html identical to index except force flag");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* ---- DOM stubs ---- */
function makeEl(){ return { innerHTML:"", textContent:"", value:"", disabled:false, style:{},
  classList:{ add(){}, remove(){} }, addEventListener(){}, focus(){}, setSelectionRange(){},
  querySelector(){ return null; }, remove(){} }; }
const els = {};
const store = {};
const sandbox = {
  console, setTimeout, Promise, Date, Math, JSON, Intl, Number, String, Array, Object, RegExp, Error, URLSearchParams,
  localStorage:{ getItem:k=>store[k]||null, setItem:(k,v)=>{store[k]=v;}, removeItem:k=>{delete store[k];} },
  location:{ href:"https://example.test/index.html", hash:"", search:"" },
  navigator:{},
  document:{ getElementById:id=>els[id]||(els[id]=makeEl()), addEventListener(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; }, createElement:makeEl, body:makeEl() },
};
sandbox.window = sandbox; sandbox.window.addEventListener = ()=>{};
sandbox.window.MASAR_CONFIG = { companyName:"مسار", webAppUrl:"", demoPin:"1234" };
vm.createContext(sandbox);
vm.runInContext(script, sandbox);
const S = sandbox;

/* ---- pure helpers / security regressions ---- */
eq(S.normalizePhone("01012345678"), "201012345678", "phone 01x normalized");
eq(S.normalizePhone("٠١٠١٢٣٤٥٦٧٨"), "201012345678", "phone Arabic-Indic normalized");
eq(S.normalizePhone("+20 101 234 5678"), "201012345678", "phone +20 normalized");
ok(S.validPhone("01012345678"), "valid phone accepted");
ok(!S.validPhone("123"), "short phone rejected");
eq(S.safeUrl("javascript:alert(1)"), "", "javascript: CV url blocked");
eq(S.safeUrl("https://drive.google.com/x"), "https://drive.google.com/x", "https CV url allowed");
ok(S.esc('<img onerror=x>') .indexOf("<img") < 0, "esc escapes HTML");
eq(S.splitList("Excel, Odoo، SAP").length, 3, "splitList Arabic comma");
eq(S.pct(1,4), 25, "pct");
eq(S.pct(1,0), 0, "pct zero denominator");

/* ---- demo data + analytics ---- */
const seed = S.seedDemo();
ok(seed.jobs.every(j=>j.priority && j.approvalStatus), "seed jobs have requisition fields");
ok(seed.candidates.some(c=>c.screeningScore!==""), "seed has screening score");
ok(seed.candidates.some(c=>c.onboardingChecklist), "seed has onboarding checklist");
S.state.jobs = seed.jobs; S.state.candidates = seed.candidates; S.state.logs = seed.logs;
const f = S.funnelStats();
eq(f.total, seed.candidates.length, "funnel total");
ok(f.hired >= 1 && f.offers >= 2, "funnel offers/hired counted");
ok(S.sourceStats().length >= 1, "source stats computed");
ok(S.timeToHireDays() > 0, "time-to-hire computed from logs");
ok(S.slaBreaches().length >= 1, "SLA breach detected in seed (old new candidate)");
eq(S.slaInfo({stage:"hired", stageChangedAt:new Date(0).toISOString()}), null, "terminal stage no SLA");
ok(S.viewPipeline().includes("خط التوظيف"), "pipeline renders");
ok(S.viewPipeline().includes("data-move-candidate"), "pipeline move control renders");
ok(S.viewAnalytics().includes("فعالية المصادر"), "analytics renders sources");
ok(S.viewAnalytics().includes("قمع التوظيف"), "analytics renders funnel");
ok(S.viewOverview().includes("تجاوزات SLA"), "overview SLA panel renders");
ok(S.viewJobs().includes("مدير التوظيف"), "jobs show hiring manager");
S.state.candPool = "pool";
ok(S.filteredCandidates().every(c=>["نعم",true,"true"].includes(c.talentPool)), "pool filter");
S.state.candPool = ""; S.state.candMinScreen = "90";
ok(S.filteredCandidates().every(c=>Number(c.screeningScore) >= 90), "min screening filter");
S.state.candMinScreen = ""; S.state.candSearch = "Odoo";
ok(S.filteredCandidates().length >= 1, "search by skills");
S.state.candSearch = "";

/* ---- demo API flows ---- */
(async function(){
  let r = await S.demoApi({action:"publicJobs"});
  ok(r.ok && r.jobs.length === 2, "publicJobs hides pending-approval job");
  r = await S.demoApi({action:"adminData", pin:"0000"});
  ok(!r.ok, "wrong demo PIN rejected");
  r = await S.demoApi({action:"apply", candidate:{jobId:"job_demo_1", name:"اختبار جديد", phone:"01099998888", skills:"Excel, SAP"}});
  ok(r.ok && r.id, "apply succeeds");
  const newId = r.id;
  r = await S.demoApi({action:"apply", candidate:{jobId:"job_demo_1", name:"مكرر", phone:"٠١٠٩٩٩٩٨٨٨٨"}});
  ok(!r.ok, "duplicate apply (Arabic digits) rejected");
  r = await S.demoApi({action:"apply", candidate:{jobId:"job_demo_3", name:"x y z", phone:"01077776666"}});
  ok(!r.ok, "apply to pending-approval job rejected");
  r = await S.demoApi({action:"apply", candidate:{jobId:"job_demo_1", name:"سبام", phone:"01066665555", website:"http://spam"}});
  ok(r.ok, "honeypot pretends success");
  let admin = await S.demoApi({action:"adminData", pin:"1234"});
  const created = admin.candidates.find(c=>c.id===newId);
  ok(created && created.skills === "Excel, SAP" && created.stageChangedAt, "applied candidate saved with skills + stageChangedAt");
  ok(!admin.candidates.some(c=>c.name==="سبام"), "honeypot candidate not saved");
  const moved = Object.assign({}, created, {stage:"contacted"});
  r = await S.demoApi({action:"saveCandidate", pin:"1234", candidate:moved});
  ok(r.ok && r.candidate.stageChangedAt >= created.stageChangedAt, "stage move updates stageChangedAt");
  const job = {title:"وظيفة اختبار", department:"تشغيل", location:"القاهرة", type:"دوام كامل", headcount:3,
    salaryMin:5000, salaryMax:7000, salaryNote:"", status:"open", description:"", requirements:"",
    customQuestion:"", priority:"urgent", hiringManager:"مدير", targetDate:"2027-01-01", approvalStatus:"pending"};
  r = await S.demoApi({action:"saveJob", pin:"1234", job});
  ok(r.ok && r.job.id, "saveJob with requisition fields");
  let pub = await S.demoApi({action:"publicJobs"});
  ok(!pub.jobs.some(j=>j.title==="وظيفة اختبار"), "new pending job hidden publicly");

  /* ---- backend with stubbed Apps Script services ---- */
  const gs = fs.readFileSync(path.join(root,"apps_script_backend","Code.gs"),"utf8");
  // in-memory sheet with OLD headers only (pre-v2) to prove migration
  function makeSheet(name, headers, rows){
    return { name, data:[headers.slice()].concat(rows.map(r=>r.slice())),
      getLastRow(){ return this.data.length; },
      getLastColumn(){ return Math.max(...this.data.map(r=>r.length)); },
      getMaxRows(){ return 1000; },
      appendRow(row){ this.data.push(row.slice()); },
      setFrozenRows(){},
      getRange(r,c,nr,nc){ const self=this; return {
        getValues(){ const out=[]; for(let i=0;i<nr;i++){ const row=[]; for(let j=0;j<nc;j++) row.push((self.data[r-1+i]||[])[c-1+j] ?? ""); out.push(row);} return out; },
        setValues(vals){ vals.forEach((row,i)=>{ self.data[r-1+i]=self.data[r-1+i]||[]; row.forEach((v,j)=>{ self.data[r-1+i][c-1+j]=v; }); }); },
        setNumberFormat(){}
      }; },
      getDataRange(){ const self=this; return { getValues(){ return self.data.map(r=>r.slice()); } }; },
      deleteRow(idx){ this.data.splice(idx-1,1); }
    };
  }
  const oldJobH = ['id','title','department','location','type','headcount','salaryMin','salaryMax','salaryNote','status','description','requirements','customQuestion','createdAt','updatedAt'];
  const oldCandH = ['id','jobId','jobTitle','name','phone','email','city','experienceYears','expectedSalary','currentSalary','source','education','graduationYear','militaryStatus','age','noticePeriod','availableStart','customAnswer','cvUrl','cvFileName','stage','contactAttempts','interviewAt','interviewer','scoreTechnical','scoreCommunication','scoreExperience','scoreCulture','evaluationNotes','offerSalary','offerSentAt','offerStatus','reason','notes','createdAt','updatedAt'];
  const sheets = {
    Jobs: makeSheet("Jobs", oldJobH, [["job_old","وظيفة قديمة","قسم","القاهرة","دوام كامل",2,5000,7000,"","open","","","","2026-01-01","2026-01-01"]]),
    Candidates: makeSheet("Candidates", oldCandH, [["cand_old","job_old","وظيفة قديمة","مرشح قديم","01012345678","","",2,6000,"","فيسبوك","","","","","","","","","","new",0,"","","","","","","","","","","","","2026-01-02","2026-01-02"]]),
    Logs: makeSheet("Logs", ['id','candidateId','candidateName','jobId','type','note','createdAt'], [])
  };
  const cache = {};
  const be = { console, Date, Math, JSON, Number, String, Array, Object, RegExp, Error,
    SpreadsheetApp:{ getActiveSpreadsheet:()=>({ getSheetByName:n=>sheets[n]||null,
      insertSheet:n=>{ sheets[n]=makeSheet(n,[],[]); sheets[n].data=[]; return sheets[n]; } }) },
    LockService:{ getScriptLock:()=>({ waitLock(){}, releaseLock(){} }) },
    PropertiesService:{ getScriptProperties:()=>({ getProperty:k=> k==="ADMIN_PIN" ? "long-pin-123" : null }) },
    Utilities:{ sleep(){}, base64Decode:b=>Buffer.from(b,"base64"), newBlob:(b,m,n)=>({b,m,n}),
      formatDate:(d,tz,f)=>"2026122812" },
    CacheService:{ getScriptCache:()=>({ get:k=> k==='HR_API_SESSION_tok' ? JSON.stringify({username:'admin',role:'Admin',permissions:{interview:true}}) : (cache[k]||null), put:(k,v)=>{cache[k]=v;} }) },
    DriveApp:{ getFoldersByName:()=>({ hasNext:()=>false }), createFolder:()=>({ createFile:()=>({ getUrl:()=>"https://drive/x" }) }) },
    ContentService:{ createTextOutput:t=>({ text:t, setMimeType(){ return this; } }), MimeType:{ JSON:"json" } }
  };
  vm.createContext(be); vm.runInContext(gs, be);
  const post = body => { const data = JSON.parse(be.doPost({postData:{contents:JSON.stringify(
    {action:"masar_"+body.action, params:[body], token: body.pin==="wrong" ? "bad" : "tok"})}}).text);
    return data.success ? data.result : { ok:false, error:data.error }; };
  let res = post({action:"adminData", pin:"wrong"});
  ok(!res.ok, "backend bad session token rejected");
  res = post({action:"adminData", pin:"long-pin-123"});
  ok(res.ok && res.jobs.length===1 && res.candidates.length===1, "backend reads old sheets");
  ok(sheets.Jobs.data[0].includes("approvalStatus"), "migration appended job columns");
  ok(sheets.Candidates.data[0].includes("stageChangedAt"), "migration appended candidate columns");
  eq(sheets.Jobs.data[1][1], "وظيفة قديمة", "old job row preserved after migration");
  eq(sheets.Candidates.data[1][3], "مرشح قديم", "old candidate row preserved after migration");
  res = post({action:"publicJobs"});
  ok(res.ok && res.jobs.length===1, "old job without approvalStatus stays public (compat)");
  res = post({action:"apply", candidate:{jobId:"job_old", name:"متقدم جديد", phone:"01122223333", skills:"Excel"}});
  ok(res.ok, "backend apply succeeds");
  res = post({action:"apply", candidate:{jobId:"job_old", name:"مكرر", phone:"+201122223333"}});
  ok(!res.ok, "backend duplicate rejected");
  res = post({action:"apply", candidate:{jobId:"job_old", name:"رابط شرير", phone:"01133334444", cvUrl:"javascript:alert(1)"}});
  ok(!res.ok, "backend javascript CV url rejected");
  res = post({action:"saveCandidate", pin:"long-pin-123", candidate:{id:"cand_old", stage:"replied", screeningScore:150}});
  ok(!res.ok, "backend screeningScore >100 rejected");
  res = post({action:"saveCandidate", pin:"long-pin-123", candidate:{id:"cand_old", stage:"replied", screeningScore:70, tags:"قوي"}});
  ok(res.ok && res.candidate.stageChangedAt && res.candidate.screeningScore===70, "backend saveCandidate stage+screening");
  res = post({action:"saveJob", pin:"long-pin-123", job:{title:"وظيفة بانتظار اعتماد", status:"open", approvalStatus:"pending", priority:"high"}});
  ok(res.ok, "backend saveJob pending");
  res = post({action:"publicJobs"});
  ok(res.ok && res.jobs.length===1, "pending job hidden from publicJobs backend");
  // formula injection: name starting with =
  res = post({action:"apply", candidate:{jobId:"job_old", name:"=SUM(A1:A2)", phone:"01144445555"}});
  ok(res.ok, "formula-name apply accepted as text");
  const nameCol = sheets.Candidates.data[0].indexOf("name");
  ok(sheets.Candidates.data.some(r=>String(r[nameCol]).startsWith("'=")), "formula injection neutralized in sheet");

  /* QA-fix regressions */
  ok(!html.includes('inputmode="numeric"'), "PIN field not numeric-only keyboard");
  ok(html.includes('<a href="index.html">لوحة التحكم</a>'), "dashboard link from apply works");
  ok(!("hiringManager" in S.publicJob(seed.jobs[0])), "publicJob strips internal fields");
  eq(S.offerGateError({stage:"offer_sent", offerApprovalStatus:"pending"}, {stage:"evaluated"}) !== "", true, "offer gate blocks unapproved");
  eq(S.offerGateError({stage:"offer_sent", offerApprovalStatus:"approved"}, {stage:"evaluated"}), "", "offer gate allows approved");
  const inv = S.candidateInvariants({stage:"hired", offerStatus:"sent", offerSalary:8000, onboardingChecklist:""}, {});
  ok(inv.offerStatus==="accepted" && inv.onboardingStatus==="in_progress", "hired invariants");
  const inv2 = S.candidateInvariants({stage:"offer_sent", offerSentAt:"", onboardingChecklist:"a", onboardingStatus:"done"}, {});
  ok(!!inv2.offerSentAt && inv2.onboardingStatus==="in_progress", "offer date + onboarding reopen");
  res = post({action:"saveCandidate", pin:"long-pin-123", candidate:{id:"cand_old", stage:"bogus_stage"}});
  ok(!res.ok, "backend bogus stage rejected");
  res = post({action:"saveJob", pin:"long-pin-123", job:{title:"سالب", headcount:-5, status:"open"}});
  ok(!res.ok, "backend negative headcount rejected");
  res = post({action:"publicJobs"});
  ok(res.ok && res.jobs.every(j=>!("hiringManager" in j) && !("approvalStatus" in j)), "backend publicJobs strips internal fields");

  /* audit-fix regressions */
  res = post({action:"adminData", pin:"long-pin-123"});
  ok(res.schemaVersion===2, "backend reports schemaVersion 2");
  res = post({action:"saveCandidate", pin:"long-pin-123", expectedUpdatedAt:"2000-01-01T00:00:00.000Z",
    candidate:{id:"cand_old", notes:"stale"}});
  ok(!res.ok, "backend rejects stale save (lost update)");
  const tagsIdx = sheets.Candidates.data[0].indexOf("tags");
  sheets.Candidates.data[0][tagsIdx] = "";
  res = post({action:"saveCandidate", pin:"long-pin-123", candidate:{id:"cand_old", notes:"after blank header"}});
  const notesIdx = sheets.Candidates.data[0].indexOf("notes");
  const candRow = sheets.Candidates.data.find(r=>r[0]==="cand_old");
  ok(res.ok && candRow[notesIdx]==="after blank header", "blank middle header does not shift update");

  // merged protocol: public apply needs no session; admin needs interview permission
  const rawPost = b => JSON.parse(be.doPost({postData:{contents:JSON.stringify(b)}}).text);
  let raw = rawPost({action:"masar_publicJobs", params:[{}]});
  ok(raw.success && raw.result.ok, "merged publicJobs without session");
  raw = rawPost({action:"masar_adminData", params:[{}]});
  ok(!raw.success && raw.error==="AUTH_REQUIRED", "merged adminData without session rejected");
  cache["HR_API_SESSION_staff"] = JSON.stringify({username:"staff",role:"Staff",permissions:{}});
  raw = rawPost({action:"masar_adminData", params:[{}], token:"staff"});
  ok(!raw.success && raw.error==="FORBIDDEN", "merged adminData without interview permission forbidden");
  cache["HR_API_SESSION_recruiter"] = JSON.stringify({username:"rec",role:"Staff",permissions:{interview:true}});
  raw = rawPost({action:"masar_adminData", params:[{}], token:"recruiter"});
  ok(raw.success && raw.result.ok, "merged adminData with interview permission allowed");
  ok(gs.includes('"masar_publicJobs", "masar_apply"'), "merged public actions whitelisted");
  // QA-fix regressions
  res = post({action:"apply", candidate:{jobId:"job_old", name:"x".repeat(5000), phone:"01155556666"}});
  ok(!res.ok, "oversized application field rejected");
  res = post({action:"saveJob", pin:"long-pin-123", expectedUpdatedAt:"2000-01-01T00:00:00.000Z",
    job:{id:"job_old", title:"عنوان محدث"}});
  ok(!res.ok, "backend rejects stale job save");
  console.log("\nPASS "+pass+"  FAIL "+fail);
  if(fail){ console.log(failures.join("\n")); process.exit(1); }
})().catch(e=>{ console.error(e); process.exit(1); });

