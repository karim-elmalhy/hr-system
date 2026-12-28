/* Merge integration tests: hr-system shell <-> Masar module.
   Run: node tests/merge-integration.test.js */
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0; const failures = [];
function ok(cond, name){ if(cond){ pass++; } else { fail++; failures.push(name); console.log("FAIL:", name); } }
const root = path.join(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

/* ---- static structure ---- */
const shell = read("index.html"), view = read("views/Interview.html"),
      masar = read("masar/index.html"), apply = read("masar/apply.html"),
      backend = read("apps_script_backend/Code.gs");
ok(shell.includes("منصة التوظيف (مسار)"), "nav renamed to Masar");
ok(view.includes('src="masar/index.html?embedded=1"'), "interview view embeds Masar");
ok(view.includes('id="recruit-panel-star"') && view.includes('id="registrationSection"'),
   "STAR archive preserved in view");
ok(view.includes('href="masar/apply.html"'), "public apply link in view");
ok(apply.includes("MASAR_FORCE_APPLY"), "apply page forces public route");
ok(masar.includes('<script src="../js/config.js"></script>'), "Masar inherits hr backend URL config");
ok(backend.includes("function masarDispatch_"), "unified backend dispatcher present");
ok(backend.includes("function saveApplicantData") && backend.includes("function saveEvaluationResult"),
   "legacy STAR backend actions preserved");
ok(!backend.includes("requirePin_"), "no separate Masar PIN in merged backend");
ok(shell.includes("location.reload()"), "logout reloads to drop loaded module state");
ok(read("js/JS_Interview.js").includes(".replace(/'/g, '%27')"), "STAR onclick quote escaping");
ok(masar.includes("إعادة تحميل نظام HR وتسجيل الدخول"), "live login points to hr session, no dead PIN");
ok(masar.includes("masar-refresh"), "Masar refreshes when tab reopened");

/* ---- recruitment tab toggle (JS_Interview) ---- */
function makeEl(){ const el = { innerHTML:"", textContent:"", value:"", style:{}, attrs:{},
  _cls:new Set(["hidden"]),
  classList:{ add(c){el._cls.add(c);}, remove(c){el._cls.delete(c);},
              toggle(c,force){ force ? el._cls.add(c) : el._cls.delete(c); },
              contains(c){ return el._cls.has(c); } },
  setAttribute(k,v){ el.attrs[k]=v; }, addEventListener(){}, focus(){} };
  return el; }
const els = {};
["recruit-panel-masar","recruit-panel-star","recruit-tab-masar","recruit-tab-star"]
  .forEach(id => els[id] = makeEl());
els["recruit-panel-masar"]._cls.delete("hidden");
const interviewSandbox = { console,
  document:{ getElementById:id=>els[id]||null, addEventListener(){},
             querySelector(){ return null; }, querySelectorAll(){ return []; } },
  localStorage:{ getItem:()=>null, setItem(){}, removeItem(){} },
  google:{ script:{ run:{ withSuccessHandler(){ return this; },
                          withFailureHandler(){ return this; } } } },
  window:{}, setTimeout, Promise, Date, Math, JSON, Number, String, Array, Object, RegExp, Error };
interviewSandbox.window = interviewSandbox;
vm.createContext(interviewSandbox);
vm.runInContext(read("js/JS_Interview.js"), interviewSandbox);
interviewSandbox.showRecruitmentTab("star");
ok(els["recruit-panel-star"]._cls.has("hidden") === false &&
   els["recruit-panel-masar"]._cls.has("hidden") === true, "tab toggle shows STAR archive");
interviewSandbox.showRecruitmentTab("masar");
ok(els["recruit-panel-masar"]._cls.has("hidden") === false &&
   els["recruit-panel-star"]._cls.has("hidden") === true, "tab toggle back to Masar");

/* ---- Masar embedded api protocol + auto-login ---- */
(async function(){
  const script = masar.match(/<script>([\s\S]*?)<\/script>/)[1];
  const store = { authToken:"tok123" };
  const mEls = {};
  const calls = [];
  const sandbox = { console, setTimeout, Promise, Date, Math, JSON, Intl, Number, String,
    Array, Object, RegExp, Error, URLSearchParams,
    localStorage:{ getItem:k=>store[k]||null, setItem:(k,v)=>{store[k]=v;}, removeItem:k=>{delete store[k];} },
    location:{ href:"https://example.test/hr/masar/index.html?embedded=1", hash:"", search:"?embedded=1" },
    navigator:{},
    fetch:(url,opts)=>{ calls.push({url, body:JSON.parse(opts.body)});
      return Promise.resolve({ json:()=>Promise.resolve(
        { success:true, result:{ ok:true, schemaVersion:2, jobs:[], candidates:[], logs:[] } }) }); },
    document:{ getElementById:id=>mEls[id]||(mEls[id]=makeEl()), addEventListener(){},
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      createElement:makeEl, body:makeEl() } };
  sandbox.window = sandbox; sandbox.window.addEventListener = ()=>{};
  sandbox.window.parent = { };  // embedded in hr shell
  sandbox.window.MASAR_CONFIG = { companyName:"مسار", webAppUrl:"https://example.test/exec", demoPin:"1234" };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  await new Promise(r => setTimeout(r, 50));
  ok(vm.runInContext("EMBEDDED", sandbox) === true, "embedded mode detected");
  ok(sandbox.state.loggedIn === true, "embedded auto-login with hr session");
  ok(calls.length >= 1 && calls[0].body.action === "masar_adminData" &&
     calls[0].body.token === "tok123", "api sends masar_* action + hr token");
  ok(sandbox.applyLink("job1").endsWith("apply.html?job=job1"), "per-job apply link");
  const res = await sandbox.api({ action:"publicJobs" });
  ok(res.ok === true && res.schemaVersion === 2, "api unwraps success/result envelope");

  console.log("\nPASS " + pass + "  FAIL " + fail);
  if (fail){ console.log(failures.join("\n")); process.exit(1); }
})().catch(e=>{ console.error(e); process.exit(1); });
