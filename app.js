/* Elhelw Coffee distributor workspace. Sensitive business operations are executed by SQL RPCs. */
(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR_PROJECT") &&
    cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_PUBLISHABLE_KEY.includes("YOUR_SUPABASE");
  const $ = (id) => document.getElementById(id);
  let erpAvailable = false;
  let sb, sessionUser, profile, distributor, activeTab = "dashboard";
  const adminTabs = [["dashboard","الرئيسية"],["people","دليل الأفراد"],["distributors","الموزعون"],["commissions","العمولات"],["products","المنتجات والأسعار"],["inventory","المخزون"],["cafes","الكافيهات"],["orders","الطلبيات"],["finance","الحسابات"],["returns","المرتجعات"],["productionCalculator","حاسبة الإنتاج"],["procurement","الموردون والمشتريات"],["adminTools","أدوات الإدارة"],["onlineStock","مخزون الأونلاين"],["sampleInventory","مخزون العينات"],["profile","ملفي الشخصي"]];
  const distTabs = [["dashboard","الرئيسية"],["inventory","مخزوني"],["cafes","الكافيهات"],["orders","الطلبيات"],["samples","العينات"],["finance","حساباتي"],["returns","المرتجعات"],["profile","ملفي الشخصي"]];
  const money = n => new Intl.NumberFormat("ar-EG",{style:"currency",currency:"EGP",maximumFractionDigits:2}).format(Number(n||0));
  const qty = n => `${Number(n||0).toLocaleString("en-US",{maximumFractionDigits:3})}`;
  const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function toast(msg){let el=document.createElement("div");el.className="toast";el.textContent=msg;document.body.append(el);setTimeout(()=>el.remove(),3000)}
  const roleLabels = {admin:"إدارة",distributor:"موزع",staff:"موظف",elhelw_staff:"موظف"};
  const statusLabels = {active:"نشط",inactive:"غير نشط",prospect:"عميل محتمل",draft:"مسودة",confirmed:"مؤكدة",preparing:"قيد التجهيز",delivered:"تم التسليم",cancelled:"ملغاة",pending:"قيد الفحص",inspected:"تم الفحص",accepted:"مقبول",rejected:"مرفوض",approved:"معتمد",completed:"مكتمل",paused:"موقوف",archived:"مؤرشف"};
  function fail(e){console.error(e);toast((window.elhelwErrorMessage?.(e)||e?.message)||"حدث خطأ. راجع البيانات وحاول مرة أخرى.");}
  async function rows(table, query){let q=sb.from(table).select(query||"*");let {data,error}=await q; if(error)throw error;return data||[]}
  async function rpc(name,args){let {data,error}=await sb.rpc(name,args);if(error)throw error;return data}
  function setContent(html){$("content").innerHTML=html;enhanceTables($("content"));window.elhelwMobileRecords($("content"))}
  function enhanceTables(root){root.querySelectorAll(".table-wrap").forEach(w=>{const table=w.querySelector("table");if(!table||w.previousElementSibling?.classList.contains("ux-search"))return;const input=document.createElement("input");input.className="ux-search";input.type="search";input.placeholder="بحث في القائمة…";input.setAttribute("aria-label","بحث في القائمة");w.before(input);input.oninput=()=>{const term=input.value.trim().toLowerCase();table.querySelectorAll("tbody tr").forEach(tr=>tr.hidden=!tr.textContent.toLowerCase().includes(term))}})}
  function navigateTo(id){goScreen(id)}
  function chartBars(items){const max=Math.max(1,...items.map(x=>x[1]));return '<div class="ux-chart">'+items.map(([label,n])=>'<div class="ux-bar-row"><span>'+esc(label)+'</span><div class="ux-track"><div style="width:'+Math.max(0,100*n/max)+'%"></div></div><strong>'+qty(n)+'</strong></div>').join("")+'</div>'}

  const bagFields = p => [["25","25 جرام"],["50","50 جرام"],["100","100 جرام"],["200","200 جرام"],["500","500 جرام"],["1000","1 كيلو"]].map(([k,l])=>field("عدد أكياس "+l,p+k,"number",'min="0" step="1" value="0" required')).join("");
  const readBags = (f,p) => Object.fromEntries(["25","50","100","200","500","1000"].map(k=>[k,Number(f.elements[p+k].value||0)]));
  const bagsKg = b => (25*b["25"]+50*b["50"]+100*b["100"]+200*b["200"]+500*b["500"]+1000*b["1000"])/1000;
  const bagsLabel = b => b ? ["25","50","100","200","500","1000"].map(k=>Number(b[k]||0)?k+"جم: "+b[k]:"").filter(Boolean).join(" · ") : "تفاصيل الأكياس غير متاحة";
  const bagsTable = b => {
    if(!b) return '<span class="muted">تفاصيل الأكياس غير متاحة</span>';
    const sizes=[["25","25 جم"],["50","50 جم"],["100","100 جم"],["200","200 جم"],["500","500 جم"],["1000","1 كجم"]];
    const items=sizes.map(([k,label])=>({label,count:Number(b[k]||0)})).filter(x=>x.count>0);
    if(!items.length) return '<span class="muted">لا توجد أكياس</span>';
    const total=items.reduce((sum,x)=>sum+x.count,0);
    return '<div class="bag-counts"><table><thead><tr><th>وزن الكيس</th><th>العدد</th></tr></thead><tbody>'+items.map(x=>'<tr><td>'+x.label+'</td><td><strong>'+x.count+'</strong></td></tr>').join('')+'</tbody></table><div class="bag-counts-total"><span>إجمالي الأكياس</span><strong>'+total+'</strong></div></div>';
  };
  function table(headers, body){return `<div class="table-wrap"><table><thead><tr>${headers.map(x=>`<th>${x}</th>`).join("")}</tr></thead><tbody>${body||`<tr><td colspan="${headers.length}" class="empty">لا توجد بيانات حتى الآن</td></tr>`}</tbody></table></div>`}
  function section(title,action=""){return `<div class="section-head"><h2>${title}</h2>${action}</div>`}
  function field(label,name,type="text",extra=""){return `<label class="field">${label}<input name="${name}" type="${type}" ${extra}></label>`}
  function selectField(label,name,options){return `<label class="field">${label}<select name="${name}" required><option value="">اختر</option>${options.map(o=>`<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("")}</select></label>`}
  function formPanel(id,title,fields,submitLabel="حفظ"){return `<form id="${id}" class="form-panel"><h3>${title}</h3><div class="form-grid">${fields}</div><div class="form-actions"><button class="primary">${submitLabel}</button><button type="button" class="secondary" data-cancel>إلغاء</button></div></form>`}
  function showForm(html){$("content").insertAdjacentHTML("afterbegin",html);$("content").querySelector("[data-cancel]")?.addEventListener("click",e=>e.target.closest("form").remove())}
  function profileComplete(){const nameOk=!!(profile?.full_name||"").trim();const photoOk=!!profile?.avatar_path;const idOk=profile?.role==="distributor"?/^\d{14}$/.test(profile?.national_id||""):(!profile?.national_id||/^\d{14}$/.test(profile.national_id));return nameOk&&photoOk&&idOk;}
  async function signedAvatarUrl(path){if(!path)return "";const {data,error}=await sb.storage.from("profile-avatars").createSignedUrl(path,3600);if(error)throw error;return data?.signedUrl||"";}
  async function refreshUserArea(){const url=await signedAvatarUrl(profile.avatar_path).catch(()=> "");const photo=url?`<img class="user-avatar" src="${url}" alt="فتح الملف الشخصي" title="فتح الملف الشخصي" role="button" tabindex="0" style="cursor:pointer">`:"";$("user-area").innerHTML=`${photo}<span>${esc(profile.full_name)} · ${profile.role==="admin"?"إدارة":"موزع"}</span><button id="logout" class="secondary">خروج</button>`;const avatar=$("user-area").querySelector(".user-avatar");if(avatar){const openProfile=()=>{activeTab="profile";renderTabs();render()};avatar.onclick=openProfile;avatar.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openProfile()}};}$("logout").onclick=async()=>{if(pushToken){const {error}=await sb.from("push_devices").delete().eq("token",pushToken);if(error)return fail(error)}await sb.auth.signOut()};}
  async function boot(){
    if(!configured){$("setup-warning").classList.remove("hidden");return}
    sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY);
    const {data:{session}}=await sb.auth.getSession();
    if(session) await loadUser(session.user); else $("auth-view").classList.remove("hidden");
    sb.auth.onAuthStateChange((event,s)=>{if(event==="SIGNED_OUT"&&!s){location.reload()}});
  }
  let staffRevision=null, staffPoll=null;
  function staffClient(){
    return {rpc:async(name,args={})=>{try{return {data:await window.ElhelwStaff.request(sb,name==="elhelw_erp_workspace"?"workspace":"command",args)}}catch(error){return {error}}}};
  }
  async function staffWorkspace(){
    const root=$("content"),host=document.createElement("section");host.id="erp-workspace";root.replaceChildren(host);
    await window.renderElhelwERP(host,staffClient(),sessionUser.id,"",{updated:w=>{
      staffRevision=w.staff_revision;$("welcome-title").textContent="أهلاً "+w.staff_name;
    }});
  }
  async function loadStaff(){
    profile={role:"staff"};activeTab="staffWorkspace";erpAvailable=false;erpSnapshot=null;
    $("auth-view").classList.add("hidden");$("workspace").classList.remove("hidden");$("tabs").replaceChildren();
    $("ux-bottom")?.remove();$("workspace").querySelector(".welcome").classList.remove("hidden");
    $("role-label").textContent="مساحة الموظف";$("welcome-title").textContent="عملي";$("welcome-subtitle").textContent="";
    const logout=document.createElement("button");logout.className="secondary";logout.textContent="خروج";logout.onclick=()=>sb.auth.signOut();
    $("user-area").replaceChildren(logout);$("refresh-btn").onclick=staffWorkspace;
    await staffWorkspace();
    let checking=false;
    const recheck=async()=>{if(checking||document.hidden||profile?.role!=="staff")return;checking=true;
      try{const state=await window.ElhelwStaff.request(sb,"status");if(state.revision!==staffRevision)await staffWorkspace();}
      catch{staffRevision=null;await staffWorkspace()}finally{checking=false}};
    clearInterval(staffPoll);staffPoll=setInterval(recheck,30000);document.addEventListener("visibilitychange",recheck);
  }
  async function loadUser(user){
    sessionUser=user;
    if(user.role==="elhelw_staff"||user.app_metadata?.elhelw_staff===true)return loadStaff();
    const {data:p,error}=await sb.from("profiles").select("*").eq("id",user.id).single();
    if(error)throw error; profile=p;
    if(profile.role==="distributor"){
      const {data:d,error:de}=await sb.from("distributors").select("*").eq("user_id",user.id).single();
      if(de)throw de;distributor=d;
    }
    $("auth-view").classList.add("hidden");$("workspace").classList.remove("hidden");
    if(!profileComplete())activeTab="profile";
    await refreshUserArea();
    $("role-label").textContent=profile.role==="admin"?"مساحة الإدارة":"مساحة المندوب";
    $("welcome-title").textContent=`أهلاً ${profile.full_name}`;
    $("welcome-subtitle").textContent=profile.role==="admin"?"إدارة شبكة الموزعين والمبيعات والمخزون.":"متابعة مخزونك وكافيهاتك وطلبياتك.";
    $("refresh-btn").onclick=async()=>{
      if(erpAvailable&&activeTab==="dashboard"){
        const {data,error}=await sb.rpc("elhelw_erp_workspace");if(error)return fail(error);
        erpSnapshot=data;renderTabs();
      }
      await render();
    };
    erpAvailable=false;erpSnapshot=null;erpEntry="";
    renderTabs();await render();initPush().catch(console.warn);
    sb.rpc("elhelw_erp_available").then(async ({data,error})=>{
      if(error && error.code!=="PGRST202") console.warn("ERP",error.message);
      if(data===true && sessionUser?.id===user.id){
        erpAvailable=true;renderTabs();
        const {data:work}=await sb.rpc("elhelw_erp_workspace");
        if(work&&sessionUser?.id===user.id){erpSnapshot=work;if(activeTab==="dashboard"&&!$("app-search")?.value)renderTabs();}
      }
    }).catch(console.warn);
  }
  const groupsAdmin=[["المبيعات","cart",["orders","cafes","products","returns"]],["المصنع","factory",["roasting","recipes","factory","productionCalculator"]],["المخازن","box",["inventory","rawStock","packaging","onlineStock","sampleInventory"]],["الحسابات","wallet",["finance","commissions"]],["التوزيع","truck",["distributors","people"]],["المشتريات","clipboard",["procurement","materials","supplierOrders"]],["الإدارة","settings",["adminTools"]]];
  const groupsDist=[["الطلبيات","cart",["orders","returns"]],["مخزوني","box",["inventory","samples"]],["الكافيهات","coffee",["cafes"]],["حساباتي","wallet",["finance"]]];
  const paths={message:'<path d="M21 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 15-4Z"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',cart:'<circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 3h3l3 13h12l2-9H6"/>',factory:'<path d="M3 21V9l7 4V9l7 4V3h4v18Z"/><path d="M7 17h2m4 0h2"/>',box:'<path d="m3 7 9-5 9 5v10l-9 5-9-5Z M3 7l9 5 9-5M12 12v10"/>',wallet:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M21 10h-6v5h6"/>',truck:'<path d="M2 5h13v13H2ZM15 10h4l3 4v4h-7"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',clipboard:'<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v5H9ZM9 12h6m-6 4h6"/>',settings:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',coffee:'<path d="M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 9h2a3 3 0 0 1 0 6h-2M7 2v3m5-3v3"/>',home:'<path d="m3 10 9-8 9 8v11H3Z M9 21v-8h6v8"/>',chart:'<path d="M3 3v18h18M7 16l5-6 4 3 5-8"/>',user:'<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>'};
  const glyph=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[k]||paths.clipboard)+'</svg>';
  let expandedGroup="";
  function goScreen(id){if(profile?.role==="staff")return;if(id==="dashboard")returnTab="dashboard";if(!profileComplete()&&id!=="profile"&&!(profile.role==="admin"&&id==="people"))return toast("أكمل بيانات الحساب أولاً");activeTab=id;if(id==="dashboard")expandedGroup="";renderTabs();window.scrollTo(0,0);return render()}
  window.elhelwHandleBack=function(){
    if(profile?.role==="staff")return $("erp-workspace")?.guideBack?.()||false;
    if(!profile||!$("tabs")||!$("tabs").getClientRects().length)return false;
    if($("chat-person-dialog")?.open){$("chat-person-dialog").close();return true}
    const cancel=document.querySelector("#content form [data-cancel]");if(cancel){cancel.click();return true}
    if(activeTab==="chat"&&(chatPeer||groupPeer)){chatPeer=null;groupPeer=null;communications().catch(fail);return true}if(activeTab==="dashboard")return false;
    const back=$("tabs").querySelector("[data-back]");if(back){back.click();return true}
    goScreen("dashboard");return true;
  };
  const screenArt = {staffAccess:"access",orders:"orders",cafes:"sales",products:"goods",returns:"return",roasting:"roast",recipes:"recipe",factory:"factory",productionCalculator:"calc",inventory:"stock",rawStock:"materials",packaging:"goods",onlineStock:"online",sampleInventory:"coffee",finance:"finance",commissions:"prices",distributors:"delivery",people:"team",procurement:"supplier",materials:"materials",supplierOrders:"buy",adminTools:"setup",samples:"coffee",reports:"reports",chat:"chat",notifications:"alerts",profile:"profile",erpWorkspace:"plan"};
  const departmentArt={cart:"orders",factory:"factory",box:"stock",wallet:"finance",truck:"delivery",clipboard:"buy",settings:"setup",coffee:"coffee"};
  const directoryLabels={staffAccess:"الموظفون والصلاحيات",erpWorkspace:"دورة الإنتاج وعمليات الشركة",roasting:"التحميص",recipes:"التوليفات",factory:"تصنيع وتعبئة",rawStock:"مخزون الخامات",packaging:"مخزون التعبئة والتغليف",materials:"الخامات وأسعار الموردين",supplierOrders:"طلبيات الموردين",procurement:"الموردون",reports:"التقارير",chat:"المحادثات",notifications:"الإشعارات",onlineStock:"مخزون الأونلاين"};
  let erpSnapshot=null, erpEntry="", returnTab="dashboard";
  function screenTile(label,picture,attr,value,sub=""){
    return '<button type="button" class="journey-tile" '+attr+'="'+esc(value)+'"><span class="scene">'+window.elhelwArt(picture)+'</span><span class="tile-copy"><strong>'+esc(label)+'</strong>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span></button>';
  }
  function renderTabs(){
    const admin=profile.role==="admin",groups=admin?groupsAdmin:groupsDist,labels={...Object.fromEntries(admin?adminTabs:distTabs),...directoryLabels};
    const supplierFiles=erpAvailable&&Array.isArray(erpSnapshot?.choices?.quotes);
    if(supplierFiles)labels.procurement="سجل الموردين القديم";
    const home=activeTab==="dashboard",menu=activeTab==="group",selected=groups.find(g=>g[0]===expandedGroup);
    const currentGroup=groups.find(g=>g[2].includes(activeTab));
    const tabs=$("tabs");document.querySelector(".welcome")?.classList.toggle("hidden",!home);
    const shortcut=(id)=>screenTile(labels[id],screenArt[id],"data-tab",id);
    if(home){
      const next=erpSnapshot&&window.ElhelwGuide.next(erpSnapshot);
      const erpEntries=erpSnapshot?window.ElhelwGuide.entries(erpSnapshot):[];
      const shortcuts=erpSnapshot?.can_manage_staff?["staffAccess","onlineStock","orders"]:admin?["onlineStock","orders","inventory"]:["orders","cafes","inventory"];
      const main=erpAvailable?'<button class="home-feature" data-erp="'+esc(next?.id||"")+'"><span class="feature-text"><small>'+ (next?'الخطوة التالية · '+esc(next.stage):'عمليات الشركة')+'</small><strong>'+esc(next?.title||"افتح دورة الإنتاج")+'</strong><span>'+esc(next?.hint||"تابع أوامر الشراء والإنتاج.")+'</span><b>متابعة ←</b></span><span class="hero-art">'+window.elhelwArt(next?.art||"factory")+'</span></button>':
        '<button class="home-feature" data-tab="orders"><span class="feature-text"><small>المبيعات والتوزيع</small><strong>طلبياتك</strong><span>تابع الطلبات والتسليم من مكان واحد.</span><b>فتح الطلبيات ←</b></span><span class="hero-art">'+window.elhelwArt("delivery")+'</span></button>';
      tabs.innerHTML='<label class="search-box"><span aria-hidden="true">⌕</span><input id="app-search" type="search" placeholder="بتدور على إيه؟" aria-label="ابحث في التطبيق كله"></label><div id="directory-matches" class="journey-grid"></div><div id="home-sections">'+main+
        '<div class="section-line"><h2>وصول سريع</h2></div><div class="quick-grid">'+shortcuts.map(shortcut).join("")+'</div><div class="section-line"><h2>أقسام التطبيق</h2></div><div class="journey-grid">'+
        (erpAvailable?screenTile("دورة الإنتاج","factory","data-erp","","من المورد لحد المنتج التام"):"")+groups.map(([title,key,ids])=>screenTile(title,departmentArt[key],"data-group",title,ids.slice(0,2).map(id=>labels[id]).join(" · "))).join("")+
        shortcut("reports")+shortcut("chat")+shortcut("notifications")+shortcut("profile")+'</div></div>';
      const index=[];for(const [group,,ids] of groups)for(const id of ids)index.push({label:labels[id],group,attr:"data-tab",id,art:screenArt[id]});
      for(const id of ["reports","chat","notifications","profile"])index.push({label:labels[id],group:"التطبيق",attr:"data-tab",id,art:screenArt[id]});
      if(erpSnapshot?.can_manage_staff)index.unshift({label:"إضافة موظف وتعديل الصلاحيات",group:"الموظفون والصلاحيات",attr:"data-tab",id:"staffAccess",art:"access"});
      const tasks=[["orders","new-order","إنشاء طلبية توزيع"],["cafes","add-cafe","إضافة كافيه"],["returns","new-return","تسجيل مرتجع"],["samples","new-sample","تسجيل عينة"],["products","add-product","إضافة منتج للبيع"],["commissions","add-commission","تحديد عمولة"],["distributors","add-dist","إضافة موزع"]];
      for(const [screen,id,label] of tasks)if(groups.some(g=>g[2].includes(screen)))index.push({label,group:labels[screen],art:screenArt[screen],attr:"data-task",id:screen+"/"+id});
      if(erpAvailable)index.unshift({label:labels.erpWorkspace,group:"دورة الإنتاج",attr:"data-erp",id:"",art:"factory"});
      index.unshift(...erpEntries.map(a=>({label:a.title,group:"عمليات الشركة · "+a.group,id:a.id,attr:"data-erp",art:a.art})));
      const search=$("app-search");search.oninput=()=>{
        const q=window.ElhelwGuide.normalize(search.value);$("home-sections").hidden=Boolean(q);
        const found=q?index.filter(i=>window.ElhelwGuide.normalize(i.label+" "+i.group).includes(q)):[];
        $("directory-matches").innerHTML=found.map(i=>screenTile(i.label,i.art,i.attr,i.id,i.group)).join("")||(q?'<p class="guide-notice">مفيش نتيجة بالاسم ده.</p>':"");
      };
    }else{
      const title=menu?selected?.[0]:labels[activeTab];
      const art=menu?departmentArt[selected?.[1]]:screenArt[activeTab];
      tabs.innerHTML='<div class="page-head"><button type="button" class="back-link" data-back aria-label="رجوع">→ رجوع</button><div><h2>'+esc(title||"")+'</h2><span class="scene">'+window.elhelwArt(art)+'</span></div></div>'+
        (menu&&selected?'<div class="journey-grid">'+
          (supplierFiles&&selected[2].includes("procurement")?screenTile("ملفات الموردين","supplier","data-erp","supplier_profiles","الأصناف وأسعار كل مورد"):"")+
          selected[2].map(shortcut).join("")+'</div>':"");
    }
    let nav=$("ux-bottom");if(!nav){nav=document.createElement("nav");nav.id="ux-bottom";nav.setAttribute("aria-label","التنقل الرئيسي");document.body.append(nav)}
    nav.innerHTML=[["dashboard","home","الرئيسية"],["reports","chart","التقارير"],["chat","message","المحادثات"],["notifications","bell","الإشعارات"],["profile","user","حسابي"]].map(([id,k,l])=>'<button type="button" data-tab="'+id+'" '+(activeTab===id?'aria-current="page" class="selected"':'')+'>'+glyph(k)+'<span>'+l+'</span></button>').join("");
    nav.onclick=e=>{const b=e.target.closest("[data-tab]");if(b)goScreen(b.dataset.tab)};
    tabs.onclick=async e=>{
      const b=e.target.closest("button");if(!b||!tabs.contains(b))return;
      if(b.hasAttribute("data-back")){
        if(activeTab==="erpWorkspace"&&$("erp-workspace")?.guideBack?.())return;
        if(!menu&&currentGroup&&returnTab==="group"){expandedGroup=currentGroup[0];goScreen("group")}else goScreen("dashboard");return;
      }
      if(b.hasAttribute("data-task")){
        const [screen,id]=b.dataset.task.split("/");returnTab="dashboard";await goScreen(screen);
        if(activeTab===screen)$(id)?.click();return;
      }
      if(b.hasAttribute("data-erp")){erpEntry=b.dataset.erp;returnTab="dashboard";goScreen("erpWorkspace");return}
      if(b.hasAttribute("data-group")){expandedGroup=b.dataset.group;goScreen("group");return}
      if(b.hasAttribute("data-tab")){returnTab=activeTab;goScreen(b.dataset.tab)}
    };
  }

  let pushToken=null,pushStarted=false;
  async function initPush(){const p=window.Capacitor?.Plugins?.PushNotifications;if(!p||!window.Capacitor.isNativePlatform()||pushStarted)return;pushStarted=true;await p.addListener("registration",async t=>{pushToken=t.value;const {error}=await sb.from("push_devices").upsert({token:t.value,user_id:sessionUser.id,language:document.documentElement.lang,updated_at:new Date().toISOString()});if(error)console.warn("Push registration failed",error.message)});await p.addListener("registrationError",e=>console.warn("Push registration error",e));await p.addListener("pushNotificationActionPerformed",e=>{const screen=e.notification.data?.screen;goScreen(screen==="onlineStock"&&profile?.role==="admin"?"onlineStock":screen==="chat"?"chat":"notifications")});await p.addListener("pushNotificationReceived",e=>toast(e.body||"إشعار جديد"));let perm=await p.checkPermissions();if(perm.receive==="prompt")perm=await p.requestPermissions();if(perm.receive==="granted")await p.register()}
  function dispatchPush(){sb.functions.invoke("dispatch-push",{body:{}}).then(({error})=>{if(error)console.warn("Push dispatch",error.message)}).catch(console.warn)}
  let chatPeer=null, commChannel=null, groupPeer=null;
  async function commQuery(q){const {data,error}=await q;if(error)throw error;return data||[]}

  const chatAvatarCache=new Map();
  async function chatAvatars(){const paths=await rpc("chat_contact_avatars",{});await Promise.all(paths.map(async p=>{if(!p.avatar_path)return;const old=chatAvatarCache.get(p.id);if(old?.path===p.avatar_path&&old.until>Date.now())return;const url=await signedAvatarUrl(p.avatar_path).catch(()=> "");if(url)chatAvatarCache.set(p.id,{path:p.avatar_path,url,until:Date.now()+3000000})}));}
  function chatAvatar(id,name){const url=chatAvatarCache.get(id)?.url;return '<span class="chat-avatar">'+(url?'<img src="'+esc(url)+'" alt="">':esc((name||"؟").trim().slice(0,1)))+'</span>'}
  const chatIcon=(d)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';

  async function openChatPerson(id){try{const p=(await rpc("chat_person_card",{p_id:id}))[0];if(!p)return toast("لا توجد بيانات متاحة");const url=await signedAvatarUrl(p.avatar_path).catch(()=> "");$("chat-person-dialog")?.remove();const dialog=document.createElement("dialog");dialog.id="chat-person-dialog";const field=(label,value)=>'<div class="chat-person-field"><small>'+esc(label)+'</small><strong>'+esc(value||"غير مسجل")+'</strong></div>';dialog.innerHTML='<div class="chat-person-top"><button type="button" aria-label="إغلاق">×</button>'+(url?'<img src="'+esc(url)+'" alt="الصورة الشخصية">':chatAvatar(p.id,p.full_name))+'<h3>'+esc(p.full_name)+'</h3></div>'+field("الاسم الثنائي",p.full_name)+((profile.role==="admin"||p.id===sessionUser.id)?field("الاسم الثلاثي",p.legal_full_name)+field("رقم البطاقة القومية",p.national_id):"")+field("الدور",p.role==="admin"?"أدمن":p.role==="distributor"?"موزع":roleLabels[p.role]||p.role)+field("معرّف المستخدم",p.id);document.body.append(dialog);dialog.querySelector("button").onclick=()=>dialog.close();dialog.addEventListener("close",()=>dialog.remove());dialog.showModal()}catch(e){fail(e)}}
  function chatLayout(key,name,avatar,subtitle,list,send,back){
    const existing=$("chat-screen");
    const same=existing?.dataset.key===key;
    if(!same){
      setContent('<section id="chat-screen" class="chat-screen" data-key="'+esc(key)+'"><header class="chat-header"><button type="button" id="chat-back" aria-label="رجوع">'+chatIcon('<path d="m9 5 7 7-7 7"/>')+'</button>'+avatar+'<div class="chat-header-name"><strong>'+esc(name)+'</strong><small>'+esc(subtitle)+'</small></div></header><div class="chat-thread" role="log" aria-live="polite"></div><form id="chat-send"><div id="chat-file-preview" hidden></div><div class="chat-compose"><button type="button" id="chat-attach" aria-label="إرفاق ملف">'+chatIcon('<path d="m21 11-9 9a6 6 0 0 1-8-8l10-10a4 4 0 0 1 6 6L10 18a2 2 0 0 1-3-3l9-9"/>')+'</button><input hidden type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf"><button type="button" id="chat-camera" aria-label="تصوير صورة">'+chatIcon('<path d="M3 6h4l2-3h6l2 3h4v14H3Z"/><circle cx="12" cy="13" r="4"/>')+'</button><input hidden type="file" name="camera" accept="image/*" capture="environment"><textarea name="body" rows="1" maxlength="4000" placeholder="اكتب رسالة…" aria-label="الرسالة"></textarea><button type="submit" class="chat-submit" aria-label="إرسال">'+chatIcon('<path d="m21 3-7 18-4-8-8-4 19-6ZM10 13 21 3"/>')+'</button></div></form></section>');
      const f=$("chat-send"),area=f.elements.body,file=f.elements.file;
      const resize=()=>{area.style.height="auto";area.style.height=area.scrollHeight+"px"};
      area.addEventListener("input",resize);resize();
      $("chat-attach").onclick=()=>file.click();
      let chosenFile=null,previewUrl=null;
      const previewFile=chosen=>{chosenFile=chosen;const preview=$("chat-file-preview");if(!preview)return;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;preview.replaceChildren();preview.hidden=!chosen;if(!chosen)return;if(chosen.type.startsWith("image/")){const img=document.createElement("img");previewUrl=URL.createObjectURL(chosen);img.src=previewUrl;img.alt="معاينة الصورة قبل الإرسال";preview.append(img)}else preview.append(document.createTextNode(chosen.name));const clear=document.createElement("button");clear.type="button";clear.textContent="×";clear.onclick=()=>{file.value="";f.elements.camera.value="";previewFile(null)};preview.append(clear)};
      file.onchange=()=>previewFile(file.files[0]||null);
      f.elements.camera.onchange=()=>previewFile(f.elements.camera.files[0]||null);
      $("chat-camera").onclick=async()=>{try{const camera=window.Capacitor?.Plugins?.Camera;if(!camera){f.elements.camera.click();return}const photo=await camera.getPhoto({source:"CAMERA",resultType:"uri",quality:100,correctOrientation:true,saveToGallery:false});if(!photo.webPath)return;const response=await fetch(photo.webPath);if(!response.ok)throw Error("تعذر قراءة الصورة");const blob=await response.blob();previewFile(new File([blob],"camera.jpg",{type:"image/jpeg"}))}catch(e){if(!/cancel/i.test(e?.message||""))fail(e)}};
      $("chat-back").onclick=back;
      if(key.startsWith("direct-")){const header=document.querySelector(".chat-header");for(const el of header.querySelectorAll(".chat-avatar,.chat-header-name")){el.setAttribute("role","button");el.tabIndex=0;el.onclick=()=>openChatPerson(key.slice(7));el.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();el.click()}}}}
      f.onsubmit=async e=>{e.preventDefault();if(f.dataset.sending)return;const body=area.value.trim(),chosen=chosenFile;if(!body&&!chosen)return;f.dataset.sending="1";f.querySelector(".chat-submit").disabled=true;try{await send(body,chosen);area.value="";file.value="";f.elements.camera.value="";previewFile(null);resize();dispatchPush();await communications();const thread=document.querySelector(".chat-thread");if(thread)thread.scrollTop=thread.scrollHeight}catch(e){fail(e)}finally{delete f.dataset.sending;f.querySelector(".chat-submit").disabled=false}};
    }
    const thread=document.querySelector(".chat-thread"),bottom=!same||thread.scrollHeight-thread.scrollTop-thread.clientHeight<100;
    thread.innerHTML=list||'<div class="chat-empty">ابدأ المحادثة برسالة جديدة</div>';bindAttachments();if(bottom)thread.scrollTop=thread.scrollHeight;
  }
  async function communications(){
    const tab=activeTab, peer=chatPeer, group=groupPeer, me=sessionUser.id;
    const contacts=await rpc("internal_contacts",{});
    const names=Object.fromEntries(contacts.map(p=>[p.id,p.full_name||roleLabels[p.role]||p.role]));
    if(tab==="chat")await chatAvatars().catch(console.warn);
    const messages=await commQuery(sb.from(tab==="chat"?"internal_messages":"internal_notices").select("*").order("created_at",{ascending:false}).limit(500));
    if(activeTab!==tab||chatPeer!==peer||groupPeer!==group)return;
    const date=x=>new Date(x).toLocaleString("ar-EG");
    if(tab==="chat"){
      if(group)return groupConversation(group,contacts);
      if(!peer){
        setContent('<div class="ux-list">'+contacts.map(p=>{const m=messages.find(x=>x.sender===p.id||x.recipient===p.id);const n=messages.filter(x=>x.sender===p.id&&!x.read_at).length;return '<button data-peer="'+p.id+'">'+chatAvatar(p.id,p.full_name)+'<div style="flex:1;min-width:0;text-align:right"><strong>'+esc(p.full_name||roleLabels[p.role]||p.role)+'</strong><div class="muted">'+esc(m?.body||"ابدأ محادثة")+'</div></div><span>'+ (n||"‹")+'</span></button>'}).join("")+'</div>');
        const groups=await commQuery(sb.from("chat_groups").select("*"));
        if(activeTab!==tab||chatPeer||groupPeer)return;
        $("content").insertAdjacentHTML("afterbegin",(profile.role==="admin"?'<button id="new-group">+ مجموعة جديدة</button>':'')+'<div class="ux-list">'+groups.map(g=>'<button data-group-chat="'+g.id+'">'+glyph("message")+'<strong>'+esc(g.name)+'</strong><span>‹</span></button>').join("")+'</div>');
        $("content").querySelectorAll("[data-group-chat]").forEach(b=>b.onclick=()=>{groupPeer=b.dataset.groupChat;communications().catch(fail)});
        if($("new-group"))$("new-group").onclick=()=>createChatGroup(contacts);
        $("content").querySelectorAll("[data-peer]").forEach(b=>b.onclick=()=>{chatPeer=b.dataset.peer;communications().catch(fail)});return;
      }
      const list=messages.filter(x=>x.sender===peer||x.recipient===peer).reverse();
      chatLayout("direct-"+peer,names[peer]||"محادثة",chatAvatar(peer,names[peer]),"محادثة خاصة",list.map(x=>'<div class="chat-bubble '+(x.sender===me?"mine":"")+'"><div class="chat-body">'+esc(isChatImage(x.attachment)&&x.body==="مرفق"?"":x.body)+'</div>'+attachmentLink(x)+'<small>'+date(x.created_at)+(x.sender===me?(x.read_at?" · ✓✓":" · ✓"):"")+'</small></div>').join(""),async(body,file)=>{const attachment=await uploadChatFile(file);await commQuery(sb.from("internal_messages").insert({recipient:peer,body:body||"مرفق",attachment}))},()=>{chatPeer=null;communications().catch(fail)});
      if(list.some(x=>x.recipient===me&&!x.read_at))await commQuery(sb.from("internal_messages").update({read_at:new Date().toISOString()}).eq("recipient",me).eq("sender",peer).is("read_at",null));
    }else{
      setContent((profile.role==="admin"?'<div class="panel-card"><h3>إرسال إشعار جديد</h3><form id="notice-send"><select name="target"><option value="all">جميع المستخدمين</option><option value="admin">الأدمنز</option><option value="distributor">الموزعون</option>'+contacts.map(p=>'<option value="'+p.id+'">'+esc(p.full_name||roleLabels[p.role]||p.role)+'</option>').join("")+'</select><input name="title" required maxlength="200" placeholder="عنوان الإشعار"><textarea name="body" required maxlength="4000" placeholder="محتوى الإشعار"></textarea><button>إرسال</button></form></div>':'')+'<button id="notice-read">تحديد الكل كمقروء</button>'+messages.filter(x=>x.recipient===me).map(x=>'<div class="panel-card"><strong>'+esc(x.stock_alert_item?"تنبيه مخزون الأونلاين":x.title)+(x.read_at?"":" •")+'</strong><p>'+esc(x.stock_alert_item?stockAlertText(x.stock_alert_item):x.body)+'</p><small>'+date(x.created_at)+'</small></div>').join(""));
      $("notice-read").onclick=async()=>{try{await commQuery(sb.from("internal_notices").update({read_at:new Date().toISOString()}).eq("recipient",me).is("read_at",null));await communications()}catch(e){fail(e)}};
      if($("notice-send"))$("notice-send").onsubmit=async e=>{e.preventDefault();try{const f=e.target.elements,t=f.target.value;const recipients=contacts.filter(p=>t==="all"||p.id===t||p.role===t);if(!recipients.length)return toast("لا يوجد مستلمون");await commQuery(sb.from("internal_notices").insert(recipients.map(p=>({recipient:p.id,title:f.title.value.trim(),body:f.body.value.trim()}))));dispatchPush();e.target.reset();toast("تم إرسال الإشعار")}catch(e){fail(e)}};
    }
  }
  function startCommunications(){if(commChannel)return;commChannel=sb.channel("internal-comms").on("postgres_changes",{event:"*",schema:"public",table:"internal_messages"},()=>{if(activeTab==="chat")communications().catch(fail)}).on("postgres_changes",{event:"INSERT",schema:"public",table:"internal_notices"},()=>{if(activeTab==="notifications"&&!document.querySelector("#notice-send :focus"))communications().catch(fail)}).on("postgres_changes",{event:"INSERT",schema:"public",table:"chat_group_messages"},()=>{if(activeTab==="chat"&&groupPeer)communications().catch(fail)}).subscribe()}

  const isChatImage=path=>/\.(jpg|jpeg|png|webp)$/i.test(path||"");
  function attachmentLink(x){return !x.attachment?"":isChatImage(x.attachment)?'<button type="button" class="chat-image" data-file="'+esc(x.attachment)+'" aria-label="عرض الصورة"><img alt="صورة المحادثة" loading="lazy"></button>':'<button type="button" class="chat-file" data-file="'+esc(x.attachment)+'">فتح المرفق</button>'}
  const chatImageUrls=new Map();
  async function chatImageUrl(path){const cached=chatImageUrls.get(path);if(cached&&cached.until>Date.now())return cached.url;const {data,error}=await sb.storage.from("chat-files").createSignedUrl(path,300);if(error)throw error;chatImageUrls.set(path,{url:data.signedUrl,until:Date.now()+240000});return data.signedUrl}
  function bindAttachments(){document.querySelectorAll(".chat-file").forEach(b=>b.onclick=async()=>{try{window.open(await chatImageUrl(b.dataset.file),"_blank")}catch(e){fail(e)}});document.querySelectorAll(".chat-image").forEach(b=>{chatImageUrl(b.dataset.file).then(url=>{if(b.isConnected)b.querySelector("img").src=url}).catch(console.warn);b.onclick=async()=>{try{const url=await chatImageUrl(b.dataset.file);const d=document.createElement("dialog");d.className="chat-image-viewer";const img=document.createElement("img");img.src=url;img.alt="الصورة بالحجم الكامل";const close=document.createElement("button");close.textContent="×";close.setAttribute("aria-label","إغلاق");close.onclick=()=>d.close();d.append(img,close);document.body.append(d);d.addEventListener("close",()=>d.remove());d.showModal()}catch(e){fail(e)}}})}
  async function uploadChatFile(file){if(!file)return null;if(file.size>10485760||!["image/jpeg","image/png","image/webp","application/pdf"].includes(file.type))throw Error("المرفق يجب أن يكون صورة أو PDF بحجم لا يتجاوز 10 ميجابايت");const path=sessionUser.id+"/"+crypto.randomUUID()+"."+({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf"}[file.type]);const {error}=await sb.storage.from("chat-files").upload(path,file,{contentType:file.type});if(error)throw error;return path}
  function createChatGroup(contacts){setContent('<div class="panel-card"><h3>مجموعة جديدة</h3><form id="group-create"><input name="name" required maxlength="100" placeholder="اسم المجموعة">'+contacts.map(p=>'<label><input type="checkbox" name="members" value="'+p.id+'">'+esc(p.full_name||roleLabels[p.role]||p.role)+'</label>').join("")+'<button>إنشاء</button></form></div>');$("group-create").onsubmit=async e=>{e.preventDefault();try{const f=e.target;const members=[...f.querySelectorAll("input:checked")].map(x=>x.value);if(!members.length)return toast("اختر المشاركين");const g=await rpc("create_internal_group",{p_name:f.elements.name.value.trim(),p_members:members});groupPeer=g;await communications()}catch(e){fail(e)}}}
  async function groupConversation(group,contacts){const g=(await commQuery(sb.from("chat_groups").select("*").eq("id",group)))[0];const list=(await commQuery(sb.from("chat_group_messages").select("*").eq("group_id",group).order("created_at",{ascending:false}).limit(200))).reverse();if(activeTab!=="chat"||groupPeer!==group)return;const names=Object.fromEntries(contacts.map(p=>[p.id,p.full_name]));chatLayout("group-"+group,g?.name||"مجموعة",'<span class="chat-avatar">'+glyph("message")+'</span>',"محادثة جماعية",list.map(x=>'<div class="chat-bubble '+(x.sender===sessionUser.id?"mine":"")+'"><strong>'+esc(x.sender===sessionUser.id?"أنت":names[x.sender]||"عضو المجموعة")+'</strong><div class="chat-body">'+esc(isChatImage(x.attachment)&&x.body==="مرفق"?"":x.body)+'</div>'+attachmentLink(x)+'<small>'+new Date(x.created_at).toLocaleString("ar-EG")+'</small></div>').join(""),async(body,file)=>{const attachment=await uploadChatFile(file);await commQuery(sb.from("chat_group_messages").insert({group_id:group,body:body||"مرفق",attachment}))},()=>{groupPeer=null;communications().catch(fail)})}

  async function render(){
    if(profile?.role==="staff")return staffWorkspace();
    if(activeTab==="staffAccess"&&erpSnapshot?.can_manage_staff){setContent('<section id="staff-access"></section>');return window.ElhelwStaff.manage($("staff-access"),sb);}
    startCommunications();
    if(activeTab==='chat'||activeTab==='notifications')return communications().catch(fail);
    if(profile && !profileComplete() && activeTab!=="profile" && !(profile.role==="admin"&&activeTab==="people")){activeTab="profile";renderTabs();return profilePage();}
    try{
      if(activeTab==="dashboard"||activeTab==="group")return setContent("");
      if(activeTab==="erpWorkspace" && erpAvailable){
        setContent('<section id="erp-workspace"></section>');
        const entry=erpEntry;erpEntry="";
        return await window.renderElhelwERP($("erp-workspace"),sb,sessionUser.id,entry,{updated:w=>{erpSnapshot=w}});
      }
      if(activeTab==="reports")return dashboard();
      if(activeTab==="products")return products();
      if(activeTab==="commissions")return commissions();
      if(activeTab==="distributors")return distributors();
      if(activeTab==="people")return peopleDirectory();
      if(activeTab==="inventory")return inventory();
      if(activeTab==="onlineStock")return onlineStock();
      if(activeTab==="cafes")return cafes();
      if(activeTab==="orders")return orders();
      if(activeTab==="samples")return samples();
      if(activeTab==="sampleInventory")return sampleInventory();
      if(activeTab==="finance")return finance();
      if(activeTab==="returns")return returnsPage();
      if(activeTab==="productionCalculator")return productionCalculator();
      if(["procurement","roasting","factory","rawStock","packaging","recipes","materials","supplierOrders"].includes(activeTab))return procurementPage();
      if(activeTab==="adminTools")return adminTools();
      if(activeTab==="profile")return profilePage();
    }catch(e){fail(e);setContent(`<div class="panel-card error">${esc((window.elhelwErrorMessage?.(e)||e.message))}</div>`)}
  }
  async function productionCalculator(){
    if(profile.role!=="admin")return setContent('<div class="panel-card error">غير مصرح لك باستخدام حاسبة الإنتاج.</div>');
    setContent('<div id="production-calculator"></div>');
    if(typeof window.renderElhelwProductionCalculator!=="function")throw new Error("ملف حاسبة الإنتاج لم يتم تحميله. حدّث التطبيق وحاول مرة أخرى.");
    window.renderElhelwProductionCalculator(sessionUser.id,sb);
  }
  async function procurementPage(){
    if(profile.role!=="admin")return setContent('<div class="panel-card error">غير مصرح لك باستخدام إدارة الموردين.</div>');
    setContent('<div id="procurement-workspace"></div>');
    if(typeof window.renderElhelwProcurement!=="function")throw new Error("ملف إدارة الموردين لم يتم تحميله. حدّث التطبيق وحاول مرة أخرى.");
    await window.renderElhelwProcurement($("procurement-workspace"),sb,({roasting:"roasting",factory:"factory",rawStock:"stock",packaging:"packaging",recipes:"recipes",materials:"materials",supplierOrders:"orders"})[activeTab]||"suppliers");
  }
  async function adminTools(){
    if(profile.role!=="admin")return setContent("غير مصرح.");
    setContent(section("أدوات الإدارة","")+
      '<div class="panel-card"><h3>تصفير بيانات التشغيل التجريبية</h3><p class="muted">يمسح كل العمليات والبيانات التشغيلية التجريبية، بما فيها الطلبيات والفواتير والتحصيلات والمرتجعات والعينات والمخزون والكافيهات والموزعين التشغيليين.</p><p class="hint">لن يتم حذف حسابات الدخول أو أدوار المستخدمين أو المنتجات والأسعار وقواعد العمولات.</p><button id="reset-demo-data" class="danger">مسح كل العمليات التجريبية</button></div>');
    $("reset-demo-data").onclick=async()=>{
      if(!confirm("تحذير نهائي: سيتم حذف كل العمليات والبيانات التشغيلية التجريبية نهائياً. هل تريد المتابعة؟"))return;
      const typed=prompt('لتأكيد المسح اكتب RESET');
      if(typed!=="RESET")return toast("تم إلغاء العملية. نص التأكيد غير مطابق.");
      const btn=$("reset-demo-data");btn.disabled=true;btn.textContent="جارٍ مسح البيانات...";
      try{await rpc("admin_reset_demo_data",{});toast("تم تصفير بيانات التجربة بنجاح");activeTab="dashboard";renderTabs();await render();}
      catch(e){btn.disabled=false;btn.textContent="مسح كل العمليات التجريبية";fail(e)}
    };
  }
  async function dashboard(){
    const [prods,cafes,orders,balances]=await Promise.all([
      rows("products","id,name,active"),rows("cafes","id,name,status"),
      rows("orders","id,status,order_number"),rows("stock_balances","quantity,bag_counts")
    ]);
    const total=balances.reduce((sum,b)=>{
      const counts=b.bag_counts||{};
      const hasBagCounts=["25","50","100","200","500","1000"].some(k=>Number(counts[k]||0)>0);
      return sum+(hasBagCounts?bagsKg(counts):Number(b.quantity||0));
    },0);
    const pending=orders.filter(o=>!["delivered","cancelled"].includes(o.status)).length;
    const delivered=orders.filter(o=>o.status==="delivered").length,cancelled=orders.filter(o=>o.status==="cancelled").length;
    setContent(`<div class="cards ux-stats">
      <div class="stat"><span>الأصناف النشطة</span><strong>${prods.filter(x=>x.active).length}</strong></div>
      <div class="stat"><span>الكافيهات</span><strong>${cafes.length}</strong></div>
      <div class="stat"><span>الطلبيات المفتوحة</span><strong>${pending}</strong></div>
      <div class="stat"><span>إجمالي المخزون الظاهر لك</span><strong>${qty(total)} كجم</strong></div>
      </div><div class="panel-card ux-report"><h2>حالة الطلبيات</h2>${chartBars([["مفتوحة",pending],["تم التسليم",delivered],["ملغاة",cancelled]])}</div><div class="panel-card ux-report"><h2>وصول سريع</h2><div class="ux-actions"><button data-quick="orders">الطلبيات</button><button data-quick="inventory">المخزون</button><button data-quick="finance">الحسابات</button></div></div>`);$("content").querySelectorAll("[data-quick]").forEach(b=>b.onclick=()=>navigateTo(b.dataset.quick));
  }
  async function products(){
    if(profile.role!=="admin")return setContent("غير مصرح.");
    const [ps,prices]=await Promise.all([rows("products"),rows("product_prices","product_id,price,effective_from")]);
    const latest={};prices.forEach(p=>{if(!latest[p.product_id]||new Date(p.effective_from)>new Date(latest[p.product_id].effective_from))latest[p.product_id]=p});
    const body=ps.map(p=>"<tr><td>"+esc(p.name)+"</td><td>"+(p.active?"نشط":"موقوف")+"</td><td>"+money(latest[p.id]?.price)+"</td><td><button class='secondary' data-edit-product='"+p.id+"'>تعديل</button></td></tr>").join("");
    setContent(section("المنتجات والأسعار",'<button id="add-product" class="primary">إضافة منتج</button>')+table(["المنتج","الحالة","السعر الحالي / كجم","إدارة"],body));
    $("add-product").onclick=()=>{showForm(formPanel("product-form","منتج جديد",field("اسم المنتج","name")+field("سعر البيع / كجم","price","number",'step="0.01" min="0" required')+field("تكلفة المنتج / كجم","cost_per_unit","number",'step="0.01" min="0" required')));
      $("product-form").onsubmit=async e=>{e.preventDefault();let f=new FormData(e.target);try{let {data,error}=await sb.from("products").insert({name:String(f.get("name")).trim(),cost_per_unit:Number(f.get("cost_per_unit"))}).select().single();if(error)throw error;let r=await sb.from("product_prices").insert({product_id:data.id,price:Number(f.get("price"))});if(r.error)throw r.error;toast("تمت إضافة المنتج");render()}catch(x){fail(x)}}};
    $("content").querySelectorAll("[data-edit-product]").forEach(btn=>btn.onclick=()=>{const p=ps.find(x=>x.id===btn.dataset.editProduct),price=latest[p.id]?.price??0;
      showForm(formPanel("product-edit-form","تعديل بيانات الصنف",field("اسم الصنف","name")+field("تكلفة الكيلو","cost_per_unit","number",'step="0.01" min="0" required')+field("سعر البيع / كجم","price","number",'step="0.01" min="0" required')+selectField("الحالة","active",[{value:"true",label:"نشط"},{value:"false",label:"موقوف"}])));
      const form=$("product-edit-form");form.elements.name.value=p.name;form.elements.cost_per_unit.value=p.cost_per_unit;form.elements.price.value=price;form.elements.active.value=String(p.active);
      form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form);try{const {error}=await sb.from("products").update({name:String(d.get("name")).trim(),cost_per_unit:Number(d.get("cost_per_unit")),active:d.get("active")==="true"}).eq("id",p.id);if(error)throw error;
        if(Number(d.get("price"))!==Number(price)){const pr=await sb.from("product_prices").insert({product_id:p.id,price:Number(d.get("price"))});if(pr.error)throw pr.error}
        toast("تم تحديث الصنف. الفواتير القديمة لم تتغير.");render();
      }catch(x){fail(x)}};
    });
  }
  async function commissions(){
    if(profile.role!=="admin")return setContent("غير مصرح.");
    const [rules,ds,ps]=await Promise.all([rows("commission_rules"),rows("distributors"),rows("products")]);
    const dn=Object.fromEntries(ds.map(x=>[x.id,x.name])),pn=Object.fromEntries(ps.map(x=>[x.id,x.name]));
    const body=rules.map(r=>`<tr><td>${esc(dn[r.distributor_id]||"")}</td><td>${esc(pn[r.product_id]||"")}</td><td>${r.commission_type==="percentage"?"نسبة مئوية":"مبلغ لكل كجم"}</td><td>${Number(r.commission_value).toLocaleString("en-US")}${r.commission_type==="percentage"?"%":" ج/كجم"}</td><td>${r.active?"نشط":"موقوف"}</td></tr>`).join("");
    setContent(section("قواعد عمولات الموزعين",'<button id="add-commission" class="primary">تحديد عمولة</button>')+table(["الموزع","الصنف","نوع العمولة","القيمة","الحالة"],body)+`<p class="hint">العمولة تُحفظ وقت إصدار الفاتورة؛ تعديل القاعدة يؤثر على التسليمات الجديدة فقط ولا يغيّر الفواتير السابقة.</p>`);
    $("add-commission").onclick=()=>{showForm(formPanel("commission-form","إضافة / تحديث قاعدة عمولة",selectField("الموزع","distributor_id",ds.map(x=>({value:x.id,label:x.name})))+selectField("الصنف","product_id",ps.map(x=>({value:x.id,label:x.name})))+selectField("نوع العمولة","commission_type",[{value:"percentage",label:"نسبة من قيمة البيع"},{value:"per_kg",label:"مبلغ ثابت لكل كجم"}])+field("قيمة العمولة","commission_value","number",'step="0.001" min="0" required')));
      $("commission-form").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{const payload={distributor_id:f.get("distributor_id"),product_id:f.get("product_id"),commission_type:f.get("commission_type"),commission_value:Number(f.get("commission_value")),active:true};const {data:existing,error:lookupError}=await sb.from("commission_rules").select("id").eq("distributor_id",payload.distributor_id).eq("product_id",payload.product_id).limit(1).maybeSingle();if(lookupError)throw lookupError;const result=existing?await sb.from("commission_rules").update(payload).eq("id",existing.id):await sb.from("commission_rules").insert(payload);if(result.error)throw result.error;toast(existing?"تم تحديث قاعدة العمولة":"تمت إضافة قاعدة العمولة");render()}catch(x){fail(x)}}};
  }
  async function distributors(){
    if(profile.role!=="admin")return setContent("غير مصرح.");
    const ds=await rows("distributors");
    const body=ds.map(d=>"<tr><td>"+esc(d.name)+"</td><td>"+esc(d.phone||"-")+"</td><td>"+(d.active?"نشط":"موقوف")+"</td><td><button class='secondary' data-edit-dist='"+d.id+"'>تعديل البيانات</button></td></tr>").join("");
    setContent(section("الموزعون",'<button id="add-dist" class="primary">إضافة موزع / حساب إداري</button>')+table(["الاسم","الهاتف","الحالة","إدارة"],body));
    $("content").querySelectorAll("[data-edit-dist]").forEach(btn=>btn.onclick=()=>{
      const d=ds.find(x=>x.id===btn.dataset.editDist);
      showForm(formPanel("dist-edit-form","تعديل بيانات الموزع",field("اسم الموزع","name")+field("رقم الهاتف","phone")+selectField("الحالة","active",[{value:"true",label:"نشط"},{value:"false",label:"موقوف"}])));
      const form=$("dist-edit-form");form.elements.name.value=d.name||"";form.elements.phone.value=d.phone||"";form.elements.active.value=String(d.active);
      form.onsubmit=async e=>{e.preventDefault();const f=new FormData(form);try{
        const {error}=await sb.from("distributors").update({name:String(f.get("name")).trim(),phone:String(f.get("phone")||"").trim()||null,active:f.get("active")==="true"}).eq("id",d.id);
        if(error)throw error;
        const {error:profileError}=await sb.from("profiles").update({full_name:String(f.get("name")).trim()}).eq("id",d.user_id);
        if(profileError)throw profileError;
        toast("تم تحديث بيانات الموزع");render();
      }catch(x){fail(x)}};
    });
    $("add-dist").onclick=()=>{showForm(formPanel("account-form","إنشاء حساب جديد",field("اسم الحساب (الاسم الظاهر)","full_name","text",'required maxlength="120"')+field("الاسم الثلاثي كما في البطاقة (للموزع)","legal_full_name","text",'maxlength="160"')+field("البريد الإلكتروني","email","email")+field("كلمة المرور","password","password",'minlength="8" required')+selectField("نوع الحساب","role",[{value:"distributor",label:"موزع"},{value:"admin",label:"مدير"}])+field("رقم البطاقة الشخصية (إجباري للموزع)","national_id","text",'inputmode="numeric" maxlength="14" minlength="14" pattern="[0-9]{14}"')+field("رقم الهاتف (للموزع)","phone")+field("الصورة الشخصية (اختياري للموزع)","avatar_file","file",'accept="image/jpeg,image/png,image/webp"')));
      const form=$("account-form"),idInput=form.elements.national_id,roleInput=form.elements.role,avatarInput=form.elements.avatar_file,legalInput=form.elements.legal_full_name;
      const syncRole=()=>{idInput.required=roleInput.value==="distributor";legalInput.required=roleInput.value==="distributor";legalInput.closest("label").hidden=roleInput.value!=="distributor";avatarInput.closest("label").hidden=roleInput.value!=="distributor";};roleInput.addEventListener("change",syncRole);syncRole();
      form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form),submit=form.querySelector("button"),name=String(d.get("full_name")||"").trim(),legalName=String(d.get("legal_full_name")||"").trim(),nationalId=String(d.get("national_id")||"").trim(),role=String(d.get("role")||"");
        if(!name)return toast("اكتب اسم الحساب");
        if(role==="distributor"&&!legalName)return toast("اكتب الاسم الثلاثي كما في البطاقة");
        if(role==="distributor"&&!/^\d{14}$/.test(nationalId))return toast("رقم البطاقة للموزع يجب أن يتكون من 14 رقمًا");
        if(nationalId&&!/^\d{14}$/.test(nationalId))return toast("رقم البطاقة يجب أن يتكون من 14 رقمًا");
        const avatar=d.get("avatar_file");if(avatar?.size>3*1024*1024)return toast("حجم الصورة يجب ألا يتجاوز 3 ميجابايت");
        if(avatar?.size&&!["image/jpeg","image/png","image/webp"].includes(avatar.type))return toast("اختر صورة JPG أو PNG أو WebP");
        submit.disabled=true;
        try{const {data:{session}}=await sb.auth.getSession();if(!session)throw new Error("انتهت الجلسة. سجل الدخول مرة أخرى.");
          const response=await fetch(cfg.SUPABASE_URL+"/functions/v1/admin-create-user",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+session.access_token,"apikey":cfg.SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({full_name:name,legal_full_name:legalName||null,national_id:nationalId||null,email:String(d.get("email")).trim(),password:d.get("password"),role,phone:String(d.get("phone")||"").trim()})});
          const result=await response.json();if(!response.ok)throw new Error(result.error||"تعذر إنشاء الحساب");
          let identityWarning="";const {error:identityError}=await sb.from("profiles").update({national_id:nationalId||null,legal_full_name:legalName||null,phone:String(d.get("phone")||"").trim()||null}).eq("id",result.user_id);if(identityError){console.error(identityError);identityWarning=" لكن تعذر حفظ رقم البطاقة؛ راجع بيانات الحساب قبل تسليمه للموزع."}
          let photoWarning="";
          if(avatar?.size){try{const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[avatar.type],path=result.user_id+"/"+Date.now()+"."+ext;
            const {error:uploadError}=await sb.storage.from("profile-avatars").upload(path,avatar,{cacheControl:"3600",upsert:false,contentType:avatar.type});if(uploadError)throw uploadError;
            const {error:updateError}=await sb.from("profiles").update({avatar_path:path}).eq("id",result.user_id);if(updateError){await sb.storage.from("profile-avatars").remove([path]);throw updateError;}
          }catch(photoError){console.error(photoError);photoWarning=" لكن تعذر رفع الصورة؛ سيُطلب من المستخدم رفعها عند أول دخول."}}
          toast("تم إنشاء الحساب وربطه بنجاح"+identityWarning+photoWarning);render();
        }catch(x){fail(x);submit.disabled=false}};
    };
  }
  async function peopleDirectory(){
    if(profile.role!=="admin")return setContent('<div class="panel-card error">غير مصرح لك بعرض دليل الأفراد.</div>');
    const [people,ds,emailResult]=await Promise.all([rows("profiles","id,full_name,legal_full_name,role,national_id,phone,avatar_path,created_at"),rows("distributors","user_id,phone"),sb.rpc("admin_list_people_emails")]);
    if(emailResult.error)throw emailResult.error;
    const emailByUser=Object.fromEntries((emailResult.data||[]).map(x=>[x.profile_id,x.email||""]));
    const phoneByUser=Object.fromEntries(ds.map(d=>[d.user_id,d.phone||""]));
    const prepared=await Promise.all(people.map(async p=>({...p,email:emailByUser[p.id]||"",avatarUrl:await signedAvatarUrl(p.avatar_path).catch(()=>""),phone:p.phone||phoneByUser[p.id]||""})));
    const card=p=>'<article class="panel-card person-card"><div class="person-summary">'+(p.avatarUrl?'<img class="profile-photo" src="'+p.avatarUrl+'" alt="صورة '+esc(p.full_name)+'">':'<div class="profile-photo profile-photo-empty">👤</div>')+'<div><h3>'+esc(p.full_name||"بدون اسم")+'</h3>'+(p.legal_full_name?'<p class="hint">الاسم الثلاثي في البطاقة: '+esc(p.legal_full_name)+'</p>':'<p class="hint">الاسم الثلاثي في البطاقة: غير مسجل</p>')+'<p class="muted">'+(p.role==="admin"?"أدمن":"موزع")+' · '+(p.phone?esc(p.phone):"لا يوجد هاتف")+'</p><p><b>الإيميل:</b> <span dir="ltr">'+esc(p.email||"غير متاح")+'</span></p>'+(p.email?'<button class="secondary" data-copy-email="'+p.id+'">نسخ الإيميل</button>':'')+'<p class="hint person-id">معرّف الحساب: <code>'+esc(p.id)+'</code></p><button class="secondary" data-copy-person="'+p.id+'">نسخ المعرّف</button></div><div class="person-actions"><button class="secondary" data-person="'+p.id+'">عرض التفاصيل</button><button class="primary" data-edit-person-card="'+p.id+'">تعديل البيانات</button></div></div></article>';
    const bindDetails=()=>{$("people-list").querySelectorAll("[data-person]").forEach(btn=>btn.onclick=()=>{const p=prepared.find(x=>x.id===btn.dataset.person);$("person-details").innerHTML='<section class="panel-card person-details">'+(p.avatarUrl?'<img class="profile-photo" src="'+p.avatarUrl+'" alt="الصورة الشخصية">':'<div class="profile-photo profile-photo-empty">👤</div>')+'<h3>'+esc(p.full_name||"بدون اسم")+'</h3><p><b>نوع الحساب:</b> '+(p.role==="admin"?"أدمن":"موزع")+'</p><p><b>معرّف الحساب الكامل:</b> <code>'+esc(p.id)+'</code> <button class="secondary" id="copy-person-id">نسخ المعرّف</button></p><p><b>الاسم الثلاثي في البطاقة:</b> '+esc(p.legal_full_name||"غير مسجل")+'</p><p><b>رقم البطاقة:</b> '+esc(p.national_id||"غير مسجل")+'</p><p><b>الهاتف:</b> '+esc(p.phone||"غير مسجل")+'</p><p><b>الإيميل:</b> <span dir="ltr">'+esc(p.email||"غير متاح")+'</span> '+(p.email?'<button class="secondary" id="copy-person-email">نسخ الإيميل</button>':'')+'</p><p><b>تاريخ إنشاء الحساب:</b> '+new Date(p.created_at).toLocaleString("ar-EG")+'</p><p><b>حالة الملف:</b> '+((p.avatar_path&&(p.full_name||"").trim()&&(p.role!=="distributor"||/^\d{14}$/.test(p.national_id||"")) )?"مكتمل":"غير مكتمل")+'</p></section>';$("copy-person-id").onclick=()=>navigator.clipboard?.writeText(p.id).then(()=>toast("تم نسخ معرّف الحساب")).catch(()=>toast("تعذر النسخ من هذا الجهاز"));
      if(p.email){$("copy-person-email").onclick=async()=>{try{await navigator.clipboard.writeText(p.email);toast("تم نسخ الإيميل");}catch(error){toast("تعذر النسخ من هذا الجهاز");}};}
      $("person-details").insertAdjacentHTML("beforeend",'<div class="form-actions"><button class="primary" id="edit-person">تعديل بيانات الشخص</button></div>');
      $("edit-person").onclick=()=>{
        const host=$("person-details");
        host.insertAdjacentHTML("beforeend",'<section class="panel-card"><h3>تعديل بيانات '+esc(p.full_name||"الحساب")+'</h3><form id="edit-person-form" class="form-grid"><label class="field">اسم الحساب الظاهر<input name="full_name" maxlength="120" required value="'+esc(p.full_name||"")+'"></label><label class="field">الاسم الثلاثي كما في البطاقة<input name="legal_full_name" maxlength="160" value="'+esc(p.legal_full_name||"")+'"></label><label class="field">رقم الهاتف<input name="phone" type="tel" maxlength="30" value="'+esc(p.phone||"")+'"></label><label class="field">رقم البطاقة الشخصية<input name="national_id" inputmode="numeric" maxlength="14" value="'+esc(p.national_id||"")+'"></label><label class="field">تغيير الصورة الشخصية<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="form-actions"><button class="primary" type="submit">حفظ التعديلات</button><button class="secondary" type="button" id="cancel-person-edit">إلغاء</button></div></form></section>');
        const form=$("edit-person-form");
        $("cancel-person-edit").onclick=()=>form.parentElement.remove();
        form.onsubmit=async e=>{
          e.preventDefault();
          const d=new FormData(form),name=String(d.get("full_name")||"").trim(),legal=String(d.get("legal_full_name")||"").trim(),phone=String(d.get("phone")||"").trim(),nid=String(d.get("national_id")||"").trim(),file=d.get("avatar");
          if(!name)return toast("اكتب اسم الحساب");
          if(nid&&!/^\d{14}$/.test(nid))return toast("رقم البطاقة يجب أن يتكون من 14 رقمًا");
          if(p.role==="distributor"&&!legal)return toast("اكتب الاسم الثلاثي للموزع");
          if(file?.size>3*1024*1024)return toast("حجم الصورة يجب ألا يتجاوز 3 ميجابايت");
          if(file?.size&& !["image/jpeg","image/png","image/webp"].includes(file.type))return toast("اختر صورة JPG أو PNG أو WebP");
          const save=form.querySelector('button[type="submit"]');save.disabled=true;
          let newPath=null;
          try{
            if(file?.size){
              const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[file.type];
              newPath=p.id+"/"+Date.now()+"."+ext;
              const {error}=await sb.storage.from("profile-avatars").upload(newPath,file,{cacheControl:"3600",upsert:false,contentType:file.type});
              if(error)throw error;
            }
            const changes={full_name:name,legal_full_name:legal||null,phone:phone||null,national_id:nid||null};
            if(newPath)changes.avatar_path=newPath;
            const {error:profileError}=await sb.from("profiles").update(changes).eq("id",p.id);
            if(profileError)throw profileError;
            if(p.role==="distributor"){
              const {error:distError}=await sb.from("distributors").update({name,phone:phone||null}).eq("user_id",p.id);
              if(distError)throw distError;
            }
            const oldPath=p.avatar_path;
            Object.assign(p,{full_name:name,legal_full_name:legal||null,phone:phone||null,national_id:nid||null});
            if(newPath){p.avatar_path=newPath;p.avatarUrl=await signedAvatarUrl(newPath).catch(()=> "");}
            if(newPath&&oldPath)await sb.storage.from("profile-avatars").remove([oldPath]);
            toast("تم تحديث بيانات الشخص بنجاح");
            renderList($("people-search").value,$("people-role").value);
            const refreshed=prepared.find(x=>x.id===p.id);
            const detailBtn=$("people-list").querySelector('[data-person="'+p.id+'"]');
            if(detailBtn)detailBtn.click();
          }catch(error){
            if(newPath)await sb.storage.from("profile-avatars").remove([newPath]);
            fail(error);save.disabled=false;
          }
        };
      };
    });};
    const renderList=(term="",role="all")=>{const filtered=prepared.filter(p=>(role==="all"||p.role===role)&&[p.full_name,p.legal_full_name,p.national_id,p.id,p.phone,p.email].some(v=>String(v||"").toLowerCase().includes(term.toLowerCase())));$("people-list").innerHTML=filtered.map(card).join("")||'<div class="panel-card empty">لا توجد نتائج مطابقة.</div>';bindDetails();$("people-list").querySelectorAll("[data-copy-person]").forEach(btn=>btn.onclick=()=>navigator.clipboard?.writeText(btn.dataset.copyPerson).then(()=>toast("تم نسخ معرّف الحساب")).catch(()=>toast("تعذر النسخ من هذا الجهاز")));$("people-list").querySelectorAll("[data-copy-email]").forEach(btn=>btn.onclick=async()=>{const p=prepared.find(x=>x.id===btn.dataset.copyEmail);if(!p?.email)return toast("لا يوجد إيميل مسجل");try{await navigator.clipboard.writeText(p.email);toast("تم نسخ الإيميل");}catch(error){toast("تعذر النسخ من هذا الجهاز");}});
    $("people-list").querySelectorAll("[data-edit-person-card]").forEach(btn=>btn.onclick=()=>{const details=$("people-list").querySelector('[data-person="'+btn.dataset.editPersonCard+'"]');if(details){details.click();$("edit-person")?.click();$("person-details").scrollIntoView({behavior:"smooth",block:"start"});}});};
    setContent(section("دليل الأفراد","")+'<div class="panel-card"><div class="form-grid"><label class="field">بحث بالاسم أو البطاقة أو المعرّف أو الهاتف<input id="people-search" type="search" placeholder="اكتب للبحث..."></label><label class="field">نوع الحساب<select id="people-role"><option value="all">كل الحسابات</option><option value="admin">الأدمنز</option><option value="distributor">الموزعون</option></select></label></div><p class="hint">إجمالي الحسابات: '+prepared.length+'</p></div><div id="people-list" class="people-list"></div><div id="person-details"></div>');
    const update=()=>renderList($("people-search").value,$("people-role").value);$("people-search").oninput=update;$("people-role").onchange=update;update();
  }

  async function exportOnlineStockPdf(products,fetchedAt){
    const filename="ELHELW-ONLINE-STOCK-"+new Date().toISOString().slice(0,10)+".pdf";
    const logo="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20906%20669%22%3E%3Cpath%20fill%3D%22%23F9A51A%22%20fill-rule%3D%22evenodd%22%20d%3D%22M636%2C176%20L626%2C180%20L617%2C188%20L612%2C198%20L611%2C212%20L615%2C223%20L622%2C231%20L628%2C235%20L634%2C237%20L648%2C238%20L658%2C235%20L669%2C226%20L674%2C216%20L675%2C202%20L671%2C191%20L663%2C182%20L650%2C176ZM475%2C44%20L463%2C49%20L453%2C60%20L450%2C68%20L450%2C82%20L455%2C93%20L465%2C102%20L477%2C106%20L487%2C106%20L500%2C101%20L508%2C93%20L513%2C83%20L514%2C72%20L512%2C64%20L509%2C58%20L503%2C51%20L492%2C45ZM365%2C24%20L365%2C208%20L366%2C209%20L366%2C216%20L367%2C217%20L368%2C227%20L372%2C239%20L380%2C254%20L392%2C266%20L406%2C274%20L427%2C280%20L453%2C281%20L454%2C282%20L528%2C281%20L529%2C280%20L541%2C279%20L554%2C275%20L572%2C265%20L581%2C256%20L589%2C243%20L596%2C220%20L597%2C205%20L598%2C204%20L598%2C165%20L602%2C160%20L670%2C160%20L676%2C157%20L678%2C153%20L678%2C25%20L677%2C23%20L673%2C20%20L617%2C20%20L612%2C24%20L612%2C55%20L617%2C60%20L635%2C60%20L636%2C61%20L636%2C115%20L632%2C119%20L603%2C119%20L599%2C116%20L598%2C111%20L598%2C26%20L592%2C20%20L563%2C20%20L557%2C25%20L557%2C34%20L556%2C35%20L556%2C170%20L557%2C171%20L557%2C197%20L556%2C198%20L556%2C210%20L550%2C223%20L539%2C234%20L522%2C241%20L508%2C241%20L507%2C242%20L453%2C241%20L433%2C236%20L423%2C231%20L415%2C223%20L411%2C216%20L407%2C204%20L407%2C197%20L406%2C196%20L406%2C27%20L400%2C20%20L369%2C20ZM903%2C22%20L896%2C17%20L862%2C17%20L859%2C18%20L855%2C22%20L853%2C27%20L853%2C146%20L829%2C163%20L826%2C162%20L803%2C146%20L803%2C26%20L802%2C23%20L795%2C17%20L760%2C17%20L756%2C19%20L752%2C25%20L752%2C170%20L753%2C173%20L756%2C176%20L781%2C194%20L756%2C211%20L752%2C216%20L752%2C443%20L754%2C446%20L781%2C466%20L778%2C470%20L766%2C478%20L700%2C478%20L699%2C477%20L699%2C381%20L698%2C380%20L697%2C365%20L693%2C352%20L685%2C337%20L678%2C329%20L664%2C320%20L651%2C316%20L393%2C316%20L392%2C317%20L381%2C318%20L366%2C324%20L360%2C328%20L349%2C340%20L344%2C350%20L344%2C353%20L341%2C360%20L340%2C373%20L339%2C374%20L339%2C393%20L341%2C393%20L341%2C386%20L346%2C377%20L350%2C373%20L359%2C368%20L627%2C368%20L636%2C373%20L640%2C377%20L645%2C387%20L645%2C460%20L643%2C465%20L636%2C473%20L627%2C478%20L287%2C478%20L284%2C475%20L284%2C28%20L281%2C22%20L275%2C18%20L242%2C18%20L239%2C19%20L234%2C24%20L232%2C30%20L232%2C89%20L233%2C90%20L233%2C473%20L232%2C476%20L229%2C478%20L160%2C478%20L159%2C477%20L159%2C344%20L158%2C343%20L158%2C332%20L154%2C318%20L151%2C312%20L144%2C304%20L136%2C299%20L126%2C296%20L38%2C296%20L23%2C300%20L13%2C306%20L8%2C311%20L3%2C320%20L0%2C334%20L0%2C492%20L1%2C493%20L2%2C504%20L7%2C515%20L18%2C525%20L35%2C530%20L107%2C530%20L108%2C531%20L108%2C596%20L111%2C606%20L118%2C618%20L128%2C627%20L135%2C631%20L144%2C634%20L158%2C635%20L158%2C531%20L159%2C530%20L779%2C530%20L787%2C527%20L824%2C500%20L828%2C499%20L849%2C514%20L854%2C516%20L854%2C572%20L857%2C585%20L862%2C595%20L873%2C606%20L884%2C612%20L894%2C615%20L904%2C615%20L904%2C492%20L903%2C489%20L873%2C466%20L902%2C445%20L904%2C441%20L904%2C221%20L899%2C210%20L876%2C195%20L879%2C191%20L901%2C176%20L904%2C171%20L904%2C24ZM69%2C347%20L92%2C347%20L103%2C355%20L107%2C363%20L108%2C368%20L108%2C478%20L107%2C479%20L52%2C479%20L51%2C478%20L51%2C367%20L53%2C360%20L56%2C355%20L62%2C350ZM827%2C225%20L829%2C225%20L853%2C242%20L853%2C416%20L829%2C434%20L826%2C434%20L806%2C419%20L803%2C418%20L803%2C242Z%22%2F%3E%3C%2Fsvg%3E";
    const cells=p=>[p.name,p.sku,p.size,p.stock_quantity==null?"—":qty(p.stock_quantity),p.reserved,p.available].map(v=>"<td>"+esc(v??"—")+"</td>").join("");
    const html='<div dir="rtl" style="background:white;color:#222;font-family:Arial,sans-serif;padding:20px"><style>@page{size:A4 portrait;margin:12mm}table.stock-pdf{width:100%;min-width:0;border-collapse:collapse;table-layout:fixed}table.stock-pdf th,table.stock-pdf td{border:1px solid #cfc2b5;padding:7px 5px;font-size:11px;color:#222;text-align:right;overflow-wrap:anywhere}table.stock-pdf th{background:#eee4d9}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}</style><div style="text-align:center"><img src="'+logo+'" style="width:95px;height:auto"><h2 style="color:#604331">تقرير مخزون الأونلاين</h2></div><p>آخر مزامنة: '+esc(new Date(fetchedAt).toLocaleString("ar-EG"))+'</p><p>عدد الأصناف: '+products.length+' · تاريخ التصدير: '+esc(new Date().toLocaleString("ar-EG"))+'</p><table class="stock-pdf"><thead><tr>'+["المنتج","الكود","الحجم","الرصيد الفعلي","المحجوز","المتاح"].map(x=>"<th>"+x+"</th>").join("")+'</tr></thead><tbody>'+products.map(p=>"<tr>"+cells(p)+"</tr>").join("")+'</tbody></table></div>';
    if(window.Capacitor?.isNativePlatform?.()){const printer=window.APP_INVOICE_PDF||window.Capacitor?.Plugins?.InvoicePdf;if(!printer?.print)throw Error("خدمة PDF غير متاحة");await printer.print({html,filename});toast("اختر Save as PDF لحفظ تقرير المخزون");return}
    if(typeof html2pdf!=="function")throw Error("مكتبة PDF غير متاحة");const host=document.createElement("div");host.style.cssText="position:fixed;left:0;top:0;width:760px;background:white;z-index:99999";host.innerHTML=html;document.body.append(host);try{await html2pdf().set({filename,margin:8,html2canvas:{scale:2,backgroundColor:"#ffffff"},jsPDF:{unit:"mm",format:"a4",orientation:"portrait"},pagebreak:{mode:["css","legacy"],avoid:"tr"}}).from(host.firstElementChild).save()}finally{host.remove()}
  }

  async function exportOnlineStockExcel(products,fetchedAt){
    if(products.length!==24||products.some(p=>![p.stock_quantity,p.reserved,p.available].every(Number.isSafeInteger)))throw Error("بيانات المخزون المركزي غير مكتملة");
    const enc=new TextEncoder(),xml=v=>String(v??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const keys=["stock_quantity","reserved","available"];
    const rows=[["تقرير المخزون المركزي"],["آخر مزامنة",new Date(fetchedAt).toLocaleString("ar-EG")],["تاريخ التصدير",new Date().toLocaleString("ar-EG")],["الصنف","الكود","الوزن (جم)","الرصيد الفعلي","المحجوز","المتاح"],...products.map(p=>[p.name,p.sku,Number(p.sku.slice(-3)),p.stock_quantity,p.reserved,p.available]),["إجمالي العبوات","","",...keys.map(k=>products.reduce((a,p)=>a+p[k],0))],["إجمالي الوزن (كجم)","","",...keys.map(k=>products.reduce((a,p)=>a+p[k]*Number(p.sku.slice(-3)),0)/1000)]];
    const sheet=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{const ref=String.fromCharCode(65+j)+(i+1);return typeof v==="number"?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t>'+xml(v)+'</t></is></c>'}).join("")+'</row>').join("");
    const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main",rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships",pkg="http://schemas.openxmlformats.org/package/2006/relationships";
    const files={
      "[Content_Types].xml":'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      "_rels/.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      "xl/workbook.xml":'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="المخزون المركزي" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml":'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews><cols><col min="1" max="2" width="28" customWidth="1"/><col min="3" max="6" width="18" customWidth="1"/></cols><sheetData>'+sheet+'</sheetData></worksheet>'
    };
    const parts=[],central=[];let offset=0,cs=0;
    const header=(n,fields)=>{const b=new Uint8Array(n),d=new DataView(b.buffer);for(const [pos,size,val] of fields)size===2?d.setUint16(pos,val,true):d.setUint32(pos,val,true);return b};
    for(const [name,content] of Object.entries(files)){
      const n=enc.encode(name),b=enc.encode(content);let crc=0xffffffff;for(const x of b){crc^=x;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}crc=(crc^0xffffffff)>>>0;
      const h=header(30,[[0,4,0x04034b50],[4,2,20],[12,2,33],[14,4,crc],[18,4,b.length],[22,4,b.length],[26,2,n.length]]);
      const c=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[14,2,33],[16,4,crc],[20,4,b.length],[24,4,b.length],[28,2,n.length],[42,4,offset]]);
      parts.push(h,n,b);central.push(c,n);offset+=h.length+n.length+b.length;cs+=c.length+n.length;
    }
    const count=Object.keys(files).length,end=header(22,[[0,4,0x06054b50],[8,2,count],[10,2,count],[12,4,cs],[16,4,offset]]);
    const blob=new Blob([...parts,...central,end],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),filename="ELHELW-CENTRAL-STOCK-"+new Date().toISOString().slice(0,10)+".xlsx";
    if(window.Capacitor?.isNativePlatform?.()){
      await window.APP_PDF_READY;
      if(!window.APP_FILESYSTEM?.writeFile||!window.APP_SHARE?.share)throw Error("خدمة حفظ الملفات غير متاحة");
      const bytes=new Uint8Array(await blob.arrayBuffer());let binary="";for(const b of bytes)binary+=String.fromCharCode(b);
      const saved=await window.APP_FILESYSTEM.writeFile({path:"ELHELW-COFFEE/"+filename,data:btoa(binary),directory:window.APP_FILESYSTEM_DIRECTORY.Cache,recursive:true});
      await window.APP_SHARE.share({title:filename,url:saved.uri,dialogTitle:"حفظ أو مشاركة ملف Excel"});
    }else{const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  }
  function stockAlertText(item){
    return item.name+" · "+item.grams+" جم — "+"العبوات المتاحة"+": "+item.available;
  }
  async function setupStockAlertControl(){
    const toggle=$("stock-alert-toggle"), message=$("stock-alert-message");
    async function setting(enabled){
      const result=await sb.rpc("online_stock_alert_setting",{enabled});
      if(result.error)throw result.error;
      if(typeof result.data!=="boolean")throw Error("تعذر تحميل إعداد التنبيه");
      return result.data;
    }
    async function sync(enabled){
      toggle.disabled=true;
      try{
        const active=await setting(enabled);
        toggle.checked=active;
        message.textContent="";
        const push=window.Capacitor?.Plugins?.PushNotifications;
        if(active && push && window.Capacitor.isNativePlatform()){
          const permission=await push.checkPermissions();
          if(permission.receive!=="granted")message.textContent="اسمح بإشعارات التطبيق من إعدادات الموبايل عشان يوصلك التنبيه وهو مقفول.";
        }
        toggle.onchange=()=>sync(toggle.checked);
      }catch(e){
        if(enabled!==null)toggle.checked=!enabled;
        message.textContent="تعذر تحميل إعداد التنبيه";
        fail(e);
        if(enabled===null){toggle.disabled=true;return;}
      }
      toggle.disabled=false;
    }
    await sync(null);
  }
  async function onlineStock(){
    if(profile.role!=="admin")return setContent('<div class="panel-card error">غير مصرح لك بعرض مخزون الأونلاين.</div>');
    setContent(section("مخزون الأونلاين",'<div class="inline-actions"><button id="refresh-online-stock" class="secondary">تحديث من الموقع ↻</button><button id="export-online-stock" disabled>تصدير PDF</button><button id="export-online-excel" disabled>تصدير Excel</button></div>')+
      '<div class="panel-card"><label style="display:flex;align-items:center;gap:.75rem"><input style="width:auto" id="stock-alert-toggle" type="checkbox" disabled>تنبيه قرب نفاد مخزون الأونلاين</label><small>نبّهني لما يتبقى ٣ عبوات أو أقل من أي صنف بعد خصم المحجوز.</small><div id="stock-alert-message" role="status"></div></div>'+
      '<div class="panel-card"><div id="online-stock-state" class="hint">جارٍ جلب المخزون من الموقع...</div></div>');
    const btn=$("refresh-online-stock"),state=$("online-stock-state"),exportBtn=$("export-online-stock"),excelBtn=$("export-online-excel");
    if(btn)btn.onclick=()=>loadOnlineStock();
    async function loadOnlineStock(){
      if(btn){btn.disabled=true;btn.textContent="جارٍ التحديث...";}
      exportBtn.disabled=true;excelBtn.disabled=true;state.textContent="جارٍ الاتصال بالمخزون المركزي...";
      try{
        const {data,error}=await sb.functions.invoke("woocommerce-stock-read",{body:{}});
        if(error)throw error;
        if(data?.source!=="central_inventory" || !Array.isArray(data.products) || data.products.length!==24 || new Set(data.products.map(p=>p.sku)).size!==24 || data.products.some(p=>![p.stock_quantity,p.reserved,p.available].every(Number.isSafeInteger) || p.available<0 || p.stock_quantity!==p.reserved+p.available))throw new Error(data?.error||"استجابة غير متوقعة من خدمة مخزون الأونلاين.");
        const products=data.products;
        excelBtn.disabled=data.source!=="central_inventory"||products.length!==24;excelBtn.onclick=async()=>{excelBtn.disabled=true;try{await exportOnlineStockExcel(products,data.fetched_at)}catch(e){fail(e)}finally{excelBtn.disabled=false}};
        exportBtn.disabled=!products.length;exportBtn.onclick=async()=>{exportBtn.disabled=true;try{await exportOnlineStockPdf(products,data.fetched_at)}catch(e){fail(e)}finally{exportBtn.disabled=false}};
        const body=products.map(p=>'<tr><td>'+esc(p.name||"-")+'</td><td>'+esc(p.sku||"-")+'</td><td>'+esc(p.size||"-")+'</td><td><strong>'+qty(p.stock_quantity)+'</strong></td><td>'+qty(p.reserved)+'</td><td>'+qty(p.available)+'</td></tr>').join("");
        state.innerHTML='<div class="hint">آخر مزامنة: '+esc(new Date(data.fetched_at).toLocaleString("ar-EG"))+' · '+products.length+' صنف</div>'+
          (products.length?table(["المنتج","الكود","الحجم","الرصيد الفعلي","المحجوز","المتاح"],body):'<div class="empty">لا توجد أصناف في المخزون المركزي.</div>');
      }catch(e){
        console.error(e);
        state.innerHTML='<div class="error">تعذر قراءة مخزون WooCommerce: '+esc((window.elhelwErrorMessage?.(e)||e.message)||"خطأ غير معروف")+'</div><p class="hint">راجع اتصال خدمة المخزون المركزي وصلاحية مفتاح القراءة.</p>';
      }finally{if(btn){btn.disabled=false;btn.textContent="تحديث من الموقع ↻";}}
    }
    await Promise.all([setupStockAlertControl(),loadOnlineStock()]);
  }
  async function inventory(){
    const [bs,ps,ds]=await Promise.all([rows("stock_balances","distributor_id,product_id,quantity,bag_counts"),rows("products"),profile.role==="admin"?rows("distributors"):Promise.resolve([distributor])]);
    const pn=Object.fromEntries(ps.map(p=>[p.id,p.name])),dn=Object.fromEntries(ds.map(d=>[d.id,d.name]));
    const bagSizes=[["50","50 جم"],["100","100 جم"],["200","200 جم"],["500","500 جم"],["1000","1 كجم"]];
    const cards=bs.map(b=>{
      const counts=b.bag_counts||{};
      const totalBags=bagSizes.reduce((sum,[k])=>sum+Number(counts[k]||0),0);
      const hasBagCounts=bagSizes.some(([k])=>Number(counts[k]||0)>0);
      const displayedWeight=hasBagCounts?bagsKg(counts):Number(b.quantity||0);
      return `<article class="inventory-stock-card">
        <div class="inventory-stock-heading"><div><span class="inventory-stock-kicker">الصنف</span><h3>${esc(pn[b.product_id]||"")}</h3></div><div class="inventory-stock-weight"><strong>${qty(displayedWeight)}</strong><span>كجم إجمالي الوزن</span></div></div>
        ${profile.role==="admin"?`<div class="inventory-stock-distributor">الموزع: <strong>${esc(dn[b.distributor_id]||"")}</strong></div>`:""}
        <div class="inventory-bags-title">تفاصيل الأكياس</div>
        <div class="inventory-bag-grid">${bagSizes.map(([k,label])=>`<div class="inventory-bag-cell"><span>${label}</span><strong>${Number(counts[k]||0).toLocaleString("ar-EG")}</strong><small>كيس</small></div>`).join("")}</div>
        <div class="inventory-bag-total"><span>إجمالي عدد الأكياس</span><strong>${totalBags.toLocaleString("ar-EG")}</strong></div>
      </article>`;
    }).join("");
    setContent(section(profile.role==="admin"?"مخزون الموزعين":"مخزوني",profile.role==="admin"?'<button id="receive-stock" class="primary">تسجيل استلام بضاعة</button>':'')+`<div class="inventory-stock-list">${cards||'<div class="empty">لا توجد أرصدة مخزون حتى الآن</div>'}</div>`);
    if(profile.role==="admin")$("content").querySelector("h2")?.insertAdjacentHTML("afterend",'<button id="adjust-stock" class="secondary">تصحيح رصيد المخزون (زيادة / خصم)</button>');
    if($("adjust-stock"))$("adjust-stock").onclick=async()=>{
      const [dlist,plist]=await Promise.all([rows("distributors"),rows("products")]);
      showForm(formPanel("adjust-form","تصحيح رصيد المخزون (زيادة / خصم)",selectField("الموزع","distributor_id",dlist.map(x=>({value:x.id,label:x.name})))+selectField("الصنف","product_id",plist.map(x=>({value:x.id,label:x.name})))+selectField("نوع التصحيح","direction",[{value:"out",label:"خصم أكياس من رصيد الموزع"},{value:"in",label:"إضافة أكياس إلى الرصيد"}])+bagFields("bags_")+field("سبب التسوية","notes")));
      const form=$("adjust-form");
      form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form);const bags=readBags(form,"bags_");if(bagsKg(bags)<=0||Object.values(bags).some(n=>!Number.isInteger(n)||n<0))return toast("أدخل أعداد أكياس صحيحة");try{await rpc("admin_adjust_stock_bags",{p_distributor_id:d.get("distributor_id"),p_product_id:d.get("product_id"),p_bags:bags,p_direction:d.get("direction"),p_notes:d.get("notes")||null});toast("تم تسجيل حركة التسوية");render()}catch(x){fail(x)}};
    };
    if($("receive-stock"))$("receive-stock").onclick=async()=>{
      const [ds2,ps2]=await Promise.all([rows("distributors"),rows("products")]);
      showForm(formPanel("receive-form","تسجيل استلام بضاعة",selectField("اسم الصنف","product_id",ps2.map(x=>({value:x.id,label:x.name})))+selectField("الموزع","distributor_id",ds2.map(x=>({value:x.id,label:x.name})))+bagFields("bags_")+'<div class="field"><span>إجمالي الوزن</span><strong id="stock-total-kg">0.000 كجم</strong></div>'+field("ملاحظات","notes")));
      const form=$("receive-form");const update=()=>{const v=readBags(form,"bags_");const ok=Object.values(v).every(n=>Number.isInteger(n)&&n>=0);const kg=bagsKg(v);$("stock-total-kg").textContent=ok?kg.toFixed(3)+" كجم":"راجع الأعداد";return ok?kg:NaN};
      ["25","50","100","200","500","1000"].forEach(k=>form.elements["bags_"+k].addEventListener("input",update));
      form.onsubmit=async e=>{e.preventDefault();const f=new FormData(form);const kg=update();if(!Number.isFinite(kg)||kg<=0)return toast("أدخل أعداد أكياس صحيحة");try{await rpc("admin_receive_stock_bags",{p_distributor_id:f.get("distributor_id"),p_product_id:f.get("product_id"),p_bags:readBags(form,"bags_"),p_notes:f.get("notes")||null});toast("تم الاستلام: "+kg.toFixed(3)+" كجم");render()}catch(x){fail(x)}};
    };
  }
  function samplePicker(host, balances, products, distributorId) {
    const names=new Map(products.filter(p=>p.active).map(p=>[p.id,p.name]));
    const options=[];
    for(const b of balances){
      if(b.distributor_id!==distributorId || !names.has(b.product_id))continue;
      for(const size of [25,50,100,200,500,1000]){
        const available=Number(b.bag_counts?.[size]||0);
        if(available>0)options.push({id:b.product_id,size,available,label:names.get(b.product_id)+" · "+size+" جم"});
      }
    }
    host.innerHTML='<div class="sample-lines"></div><button type="button" class="secondary sample-add">+ إضافة عينة أخرى</button><p class="sample-total" aria-live="polite"></p>';
    const list=host.querySelector(".sample-lines"), add=host.querySelector(".sample-add"), total=host.querySelector(".sample-total");
    function update(){
      const rows=Array.from(list.children);
      const chosen=new Set(rows.map(row=>row.querySelector("select").value).filter(Boolean));
      let grams=0;
      for(const row of rows){
        const select=row.querySelector("select"),count=row.querySelector("input");
        for(const o of select.options)o.disabled=o.value!==select.value && chosen.has(o.value);
        const item=select.value===""?null:options[Number(select.value)];
        count.disabled=!item;
        if(item){count.max=item.available;grams+=item.size*(Number(count.value)||0)}
        row.querySelector("small").textContent=item?"المتاح: "+item.available:"";
        row.querySelector("button").hidden=rows.length===1;
      }
      add.disabled=rows.length>=options.length || chosen.size!==rows.length;
      total.textContent=options.length?"إجمالي وزن العينات: "+(grams/1000).toFixed(3)+" كجم":"لا توجد أكياس عينات متاحة لهذا الموزع";
    }
    function append(){
      const row=document.createElement("div");row.className="sample-line";
      row.innerHTML='<label>الصنف وحجم الكيس<select required><option value="">اختر</option></select></label><label>عدد الأكياس<input type="number" inputmode="numeric" min="1" step="1" value="1" required></label><small></small><button type="button" class="secondary">إزالة</button>';
      const select=row.querySelector("select");
      options.forEach((o,i)=>select.add(new Option(o.label,String(i))));
      select.onchange=()=>{row.querySelector("input").value="1";update()};
      row.querySelector("input").oninput=update;
      row.querySelector("button").onclick=()=>{row.remove();update()};
      list.append(row);update();
    }
    add.onclick=append;
    if(options.length)append();else update();
    return ()=>{
      const grouped=new Map();
      for(const row of list.children){
        const value=row.querySelector("select").value,item=options[Number(value)],count=Number(row.querySelector("input").value);
        if(!value||!item||!Number.isSafeInteger(count)||count<1||count>item.available)throw Error("راجع صنف العينة وعدد الأكياس");
        if(!grouped.has(item.id))grouped.set(item.id,{product_id:item.id,bags:{}});
        grouped.get(item.id).bags[item.size]=count;
      }
      if(!grouped.size)throw Error("لا توجد أكياس عينات متاحة لهذا الموزع");
      return Array.from(grouped.values());
    };
  }

  function handleSampleVisit(form, getPayload, success){
    let request=crypto.randomUUID(),lastPayload;
    const submit=form.querySelector(".form-actions .primary");
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;submit.disabled=true;
      try{
        const payload=getPayload(),serialized=JSON.stringify(payload);
        if(lastPayload!==undefined && serialized!==lastPayload)request=crypto.randomUUID();
        lastPayload=serialized;
        await rpc("save_cafe_sample_visit",{p_request:request,...payload});
        toast(success());await render();
      }catch(error){fail(error);submit.disabled=false}
    };
  }
  async function cafes(){
    const cs=await rows("cafes");
    const mapUrl=c=>c.latitude!=null&&c.longitude!=null
      ?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(c.latitude+","+c.longitude)
      :c.address?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(c.address):"";
    const body=cs.map(c=>"<tr><td>"+esc(c.name)+"</td><td>"+esc(c.contact_name||"-")+"</td><td>"+esc(c.phone||"-")+"</td><td>"+esc(c.address||"-")+"</td><td>"+(c.notes?'<span style="white-space:pre-wrap">'+esc(c.notes)+'</span>':"-")+"</td><td>"+(mapUrl(c)?'<a class="secondary" href="'+mapUrl(c)+'" target="_blank" rel="noopener">فتح الخريطة</a>':"-")+"</td><td>"+esc(statusLabels[c.status]||c.status)+"</td><td>"+((profile.role==="admin"||c.distributor_id===distributor?.id)?"<button data-edit-cafe=\""+c.id+"\" class=\"secondary\">تعديل</button>":"")+(profile.role==="admin"?" <select data-cafe-status=\""+c.id+"\"><option value=\"prospect\">محتمل</option><option value=\"active\">نشط</option><option value=\"inactive\">أرشيف</option></select>":"")+"</td></tr>").join("");
    setContent(section("الكافيهات",'<button id="add-cafe" class="primary">إضافة كافيه</button>')+table(["الكافيه","المسؤول","الهاتف","العنوان","ملاحظات","الموقع","الحالة","إدارة"],body));

    let leafletPromise=null;
    const loadLeaflet=()=>{
      if(window.L)return Promise.resolve(window.L);
      if(leafletPromise)return leafletPromise;
      leafletPromise=new Promise((resolve,reject)=>{
        if(!document.querySelector('link[data-leaflet-css]')){
          const css=document.createElement("link");css.rel="stylesheet";css.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";css.dataset.leafletCss="1";document.head.appendChild(css);
        }
        const script=document.createElement("script");script.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";script.onload=()=>resolve(window.L);script.onerror=()=>reject(new Error("تعذر تحميل الخريطة. تحقق من اتصال الإنترنت."));document.head.appendChild(script);
      });
      return leafletPromise;
    };
    const mapFields=(c={})=>'<div class="field" style="grid-column:1/-1"><span>تحديد موقع الكافيه على الخريطة</span><div id="cafe-location-map" style="height:260px;width:100%;border-radius:12px;z-index:1;background:#eee"></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" id="cafe-use-gps" class="secondary">تحديد موقعي الحالي GPS</button><span id="cafe-map-status" class="hint">اضغط على الخريطة لوضع الدبوس أو اسحبه للموقع الصحيح.</span></div></div>'+field("خط العرض (Latitude)","latitude","number",'step="any"')+field("خط الطول (Longitude)","longitude","number",'step="any"');
    const setupMap=async form=>{
      const latInput=form.elements.latitude,lngInput=form.elements.longitude,status=$("cafe-map-status");
      let map,marker;
      const setPoint=(lat,lng,zoom=true)=>{
        latInput.value=Number(lat).toFixed(6);lngInput.value=Number(lng).toFixed(6);
        if(map){const point=[Number(lat),Number(lng)];if(marker)marker.setLatLng(point);else marker=window.L.marker(point,{draggable:true}).addTo(map);if(zoom)map.setView(point,16);marker.off("dragend");marker.on("dragend",()=>{const p=marker.getLatLng();setPoint(p.lat,p.lng,false)});}
      };
      try{
        const L=await loadLeaflet();
        if(!form.isConnected)return;
        const initial=latInput.value&&lngInput.value?[Number(latInput.value),Number(lngInput.value)]:[30.0444,31.2357];
        map=L.map("cafe-location-map").setView(initial,latInput.value&&lngInput.value?16:11);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
        if(latInput.value&&lngInput.value)setPoint(latInput.value,lngInput.value,false);
        map.on("click",e=>setPoint(e.latlng.lat,e.latlng.lng));
        requestAnimationFrame(()=>map.invalidateSize());
        if(status)status.textContent="اضغط على الخريطة لتحديد الموقع أو اسحب الدبوس لتعديله.";
      }catch(error){if(status)status.textContent="الخريطة غير متاحة حاليًا؛ يمكنك إدخال الإحداثيات يدويًا أو استخدام GPS.";}
      if(!form.isConnected)return;
      $("cafe-use-gps").onclick=async()=>{
        const gpsButton=$("cafe-use-gps");
        gpsButton.disabled=true;
        if(status)status.textContent="جارٍ طلب صلاحية الموقع وتحديد موقعك...";
        try{
          const options={enableHighAccuracy:true,timeout:25000,maximumAge:0};
          let pos;
          const nativeGeo=window.Capacitor?.Plugins?.Geolocation;
          if(nativeGeo){
            const permission=await nativeGeo.requestPermissions();
            if(permission.location!=="granted"&&permission.coarseLocation!=="granted"){
              throw new Error("تم رفض صلاحية الموقع. افتح إعدادات التطبيق واسمح بالوصول إلى الموقع أثناء استخدام التطبيق.");
            }
            pos=await nativeGeo.getCurrentPosition(options);
          }else{
            if(!navigator.geolocation)throw new Error("تحديد الموقع غير مدعوم في هذا المتصفح.");
            pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,options));
          }
          setPoint(pos.coords.latitude,pos.coords.longitude);
          if(status)status.textContent="تم تحديد موقعك. حرّك الدبوس إذا لزم الأمر.";
        }catch(error){
          console.error("Cafe GPS error:",error);
          let message=error?.message||"حدث خطأ غير معروف أثناء تحديد الموقع.";
          if(error?.code===1)message="تم رفض صلاحية الموقع. اسمح للتطبيق بالوصول إلى الموقع من إعدادات أندرويد.";
          else if(error?.code===2)message="تعذر الوصول إلى إشارة الموقع. جرّب تفعيل دقة الموقع العالية.";
          else if(error?.code===3)message="انتهت مهلة تحديد الموقع. جرّب مرة أخرى في مكان مفتوح.";
          if(status)status.textContent=message;
        }finally{gpsButton.disabled=false;}
      };
      [latInput,lngInput].forEach(input=>input.addEventListener("change",()=>{
        const lat=Number(latInput.value),lng=Number(lngInput.value);
        if(latInput.value&&lngInput.value&&Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=-90&&lat<=90&&lng>=-180&&lng<=180)setPoint(lat,lng);
      }));
    };
    const coordinates=form=>{const lat=String(form.elements.latitude.value||"").trim(),lng=String(form.elements.longitude.value||"").trim();if(!lat&&!lng)return {latitude:null,longitude:null};if(!lat||!lng||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lng))||Number(lat)<-90||Number(lat)>90||Number(lng)<-180||Number(lng)>180)throw new Error("أدخل إحداثيات صحيحة لخط العرض والطول");return {latitude:Number(lat),longitude:Number(lng)};};

    if(profile.role==="admin"){
      $("content").querySelectorAll("[data-cafe-status]").forEach(sel=>{const c=cs.find(x=>x.id===sel.dataset.cafeStatus);sel.value=c?.status||"active";sel.onchange=async()=>{try{const {error}=await sb.from("cafes").update({status:sel.value}).eq("id",c.id);if(error)throw error;toast("تم تحديث حالة الكافيه");render()}catch(x){fail(x)}}});
      $("content").querySelectorAll("[data-edit-cafe]").forEach(btn=>btn.insertAdjacentHTML("afterend",'<button data-delete-cafe="'+btn.dataset.editCafe+'" class="danger">حذف / أرشفة</button>'));
      $("content").querySelectorAll("[data-delete-cafe]").forEach(btn=>btn.onclick=async()=>{if(!confirm("حذف الكافيه إن لم يكن له سجل معاملات، وإلا سيتم أرشفته؟"))return;try{const result=await rpc("admin_delete_cafe",{p_cafe_id:btn.dataset.deleteCafe});toast(result==="deleted"?"تم حذف الكافيه":"للكافيه سجل سابق؛ تم أرشفته للحفاظ على التاريخ");render()}catch(x){fail(x)}});
    }
      $("content").querySelectorAll("[data-edit-cafe]").forEach(btn=>btn.onclick=()=>{
        const c=cs.find(x=>x.id===btn.dataset.editCafe);
        showForm(formPanel("cafe-edit-form","تعديل بيانات الكافيه",field("اسم الكافيه","name")+field("اسم المسؤول","contact_name")+field("الهاتف","phone")+field("العنوان","address")+'<label class="field">ملاحظات عن الكافيه<textarea name="notes" rows="3" style="width:100%"></textarea></label>'+mapFields(c)));
        const form=$("cafe-edit-form");
        for(const k of ["name","contact_name","phone","address","notes","latitude","longitude"])if(form.elements[k])form.elements[k].value=c[k]??"";
        setupMap(form);
        form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form);try{const coords=coordinates(form);await rpc("edit_assigned_cafe",{p_cafe_id:c.id,p_details:{name:String(d.get("name")||"").trim(),contact_name:String(d.get("contact_name")||"").trim()||null,phone:String(d.get("phone")||"").trim()||null,address:String(d.get("address")||"").trim()||null,notes:String(d.get("notes")||"").trim()||null,...coords}});toast("تم تعديل بيانات الكافيه");render()}catch(x){fail(x)}};
      });
    $("add-cafe").onclick=async()=>{
      const ds=profile.role==="admin"?await rows("distributors"):[];
      const [ps,balances]=await Promise.all([rows("products"),rows("sample_stock_balances")]);
      const distributorOptions=profile.role==="admin"?selectField("الموزع المسؤول","distributor_id",ds.filter(x=>x.active).map(x=>({value:x.id,label:x.name}))):"";
      const sampleBlock='<label class="field" style="display:flex;align-items:center;gap:10px"><input type="checkbox" id="cafe-got-samples" name="got_samples" style="width:auto"> الكافيه استلم عينات أثناء التسجيل</label><fieldset id="cafe-sample-fields" hidden disabled><div class="sample-picker"></div>'+field("ملاحظات العينات","sample_feedback")+'</fieldset>';
      showForm(formPanel("cafe-form","كافيه جديد",distributorOptions+field("اسم الكافيه","name")+field("اسم المسؤول","contact_name")+field("الهاتف","phone")+field("العنوان","address")+'<label class="field">ملاحظات عن الكافيه<textarea name="notes" rows="3" style="width:100%"></textarea></label>'+sampleBlock+mapFields()));
      const form=$("cafe-form");setupMap(form);
      const toggle=$("cafe-got-samples"),fields=$("cafe-sample-fields");
      let readLines;
      const refresh=()=>{readLines=samplePicker(fields.querySelector(".sample-picker"),balances,ps,profile.role==="admin"?form.elements.distributor_id.value:distributor?.id)};
      refresh();
      if(profile.role==="admin")form.elements.distributor_id.onchange=refresh;
      toggle.onchange=()=>{fields.hidden=fields.disabled=!toggle.checked};
      handleSampleVisit(form,()=>{
        const d=new FormData(form);
        const coords=coordinates(form);
        const p={name:String(d.get("name")||"").trim(),contact_name:String(d.get("contact_name")||"").trim()||null,phone:String(d.get("phone")||"").trim()||null,address:String(d.get("address")||"").trim()||null,notes:String(d.get("notes")||"").trim()||null,distributor_id:distributor?.id||d.get("distributor_id"),...coords};
        return {p_new_cafe:p,p_cafe_id:null,p_lines:toggle.checked?readLines():[],p_feedback:toggle.checked?d.get("sample_feedback")||null:null};
      },()=>toggle.checked?"تمت إضافة الكافيه وتسجيل العينات وخصمها من مخزون الموزع":"تمت إضافة الكافيه");
    };
  }
  async function orders(){
    const [os,cs,ds]=await Promise.all([rows("orders"),rows("cafes"),profile.role==="admin"?rows("distributors"):Promise.resolve([distributor])]);
    const cn=Object.fromEntries(cs.map(c=>[c.id,c.name])),dn=Object.fromEntries(ds.map(d=>[d.id,d.name]));
    const body=os.map(o=>`<tr><td>#${o.order_number}</td><td>${esc(cn[o.cafe_id]||"")}</td><td>${esc(dn[o.distributor_id]||"")}</td><td>${esc(o.expected_delivery||"-")}</td><td><span class="pill">${esc(statusLabels[o.status]||o.status)}</span>${o.status==="cancelled"?'<small class="muted">ملغاة</small>':""}</td><td>${o.status==="confirmed"||o.status==="preparing"?`<button class="primary" data-deliver="${o.id}">تأكيد التسليم</button> <button class="danger" data-cancel-order="${o.id}">إلغاء الطلبية</button>`:""}</td></tr>`).join("");
    setContent(section("الطلبيات",'<button id="new-order" class="primary">طلبية جديدة</button>')+table(["رقم","الكافيه","الموزع","موعد التسليم","الحالة","إجراء"],body));
    $("new-order").onclick=async()=>{const [cs2,ps2,ds2]=await Promise.all([rows("cafes"),rows("products"),profile.role==="admin"?rows("distributors"):Promise.resolve([distributor])]);showForm(formPanel("order-form","طلبية جديدة",selectField("الكافيه","cafe_id",cs2.map(x=>({value:x.id,label:x.name})))+(profile.role==="admin"?selectField("الموزع","distributor_id",ds2.map(x=>({value:x.id,label:x.name}))):"")+field("موعد التسليم","expected_delivery","date")+selectField("المنتج","product_id",ps2.map(x=>({value:x.id,label:x.name})))+bagFields("bags_")+'<div class="field"><span>إجمالي الوزن</span><strong id="order-total-kg">0.000 كجم</strong></div>'+field("ملاحظات","notes")));
      const form=$("order-form");const update=()=>{const v=readBags(form,"bags_");const ok=Object.values(v).every(n=>Number.isInteger(n)&&n>=0);const kg=bagsKg(v);$("order-total-kg").textContent=ok?kg.toFixed(3)+" كجم":"راجع الأعداد";return ok?kg:NaN};["25","50","100","200","500","1000"].forEach(k=>form.elements["bags_"+k].addEventListener("input",update));
      form.onsubmit=async e=>{e.preventDefault();const f=new FormData(form);const kg=update();if(!Number.isFinite(kg)||kg<=0)return toast("أدخل أعداد أكياس صحيحة");try{await rpc("create_distributor_order_bags",{p_cafe_id:f.get("cafe_id"),p_distributor_id:distributor?.id||f.get("distributor_id"),p_product_id:f.get("product_id"),p_bags:readBags(form,"bags_"),p_expected_delivery:f.get("expected_delivery")||null,p_notes:f.get("notes")||null});toast("تم إنشاء الطلبية · "+kg.toFixed(3)+" كجم");render()}catch(x){fail(x)}}};
    $("content").querySelectorAll("[data-deliver]").forEach(b=>b.onclick=async()=>{if(!confirm("تأكيد تسليم الطلبية وخصمها من المخزون؟"))return;try{await rpc("deliver_order",{p_order_id:b.dataset.deliver});toast("تم التسليم وإنشاء الفاتورة");render()}catch(x){fail(x)}});
    $("content").querySelectorAll("[data-cancel-order]").forEach(b=>b.onclick=async()=>{
      const reason=prompt("سبب إلغاء الطلبية (اختياري):")||null;
      if(!confirm("إلغاء الطلبية نهائيًا؟ لن يمكن تسليمها بعد الإلغاء."))return;
      b.disabled=true;
      try{await rpc("cancel_undelivered_order",{p_order_id:b.dataset.cancelOrder,p_reason:reason});toast("تم إلغاء الطلبية بنجاح");render()}
      catch(x){b.disabled=false;fail(x)}
    });
  }
  async function sampleInventory(){
    if(profile.role!=="admin")return setContent('<div class="panel-card error">غير مصرح.</div>');
    const [bs,ps,ds,moves]=await Promise.all([
      rows("sample_stock_balances"),rows("products"),rows("distributors"),
      rows("sample_stock_movements")
    ]);
    const pn=Object.fromEntries(ps.map(x=>[x.id,x.name])),dn=Object.fromEntries(ds.map(x=>[x.id,x.name]));
    const company=bs.filter(x=>!x.distributor_id),distributed=bs.filter(x=>x.distributor_id);
    const stockCard=(b,owner)=>{const counts=b.bag_counts||{};return '<article class="inventory-stock-card"><div class="inventory-stock-heading"><div><span class="inventory-stock-kicker">'+owner+'</span><h3>'+esc(pn[b.product_id]||"")+'</h3></div><div class="inventory-stock-weight"><strong>'+qty(b.quantity)+'</strong><span>كجم</span></div></div>'+bagsTable(counts)+'</article>'};
    const movementNames={company_in:"إضافة لمخزون الشركة",company_out:"خصم من مخزون الشركة",issued_to_distributor:"تسليم للموزع",distributed_to_cafe:"توزيع على كافيه",returned_to_company:"مرتجع للشركة",adjustment_in:"تسوية بالزيادة",adjustment_out:"تسوية بالخصم"};
    const movementRows=moves.slice().sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).map(m=>'<tr><td>'+new Date(m.created_at).toLocaleString("ar-EG")+'</td><td>'+esc(pn[m.product_id]||"")+'</td><td>'+esc(dn[m.distributor_id]||"مخزون الشركة")+'</td><td>'+esc(movementNames[m.movement_type]||m.movement_type)+'</td><td>'+qty(m.quantity)+' كجم</td><td>'+esc(bagsLabel(m.bag_counts))+'</td><td>'+esc(m.notes||"-")+'</td></tr>').join("");
    setContent(section("مخزون العينات",'<button id="sample-company-add" class="primary">إضافة لمخزون عينات الشركة</button> <button id="sample-issue" class="secondary">تسليم عينات لموزع</button>')+
      '<div class="panel-card"><h3>مخزون عينات الشركة</h3><div class="inventory-stock-list">'+(company.map(b=>stockCard(b,"مخزون الشركة")).join("")||'<p class="empty">لا يوجد مخزون عينات مسجل.</p>')+'</div></div>'+
      '<div class="panel-card"><h3>مخزون العينات مع الموزعين</h3><div class="inventory-stock-list">'+(distributed.map(b=>stockCard(b,"الموزع: "+(dn[b.distributor_id]||""))).join("")||'<p class="empty">لم يتم تسليم عينات لأي موزع.</p>')+'</div></div>'+
      '<div class="panel-card"><h3>سجل حركات العينات</h3>'+table(["التاريخ","الصنف","الموزع / المصدر","الحركة","الكمية","تفاصيل الأكياس","ملاحظات"],movementRows)+'</div>');
    const bindBagsForm=(formId,totalId)=>{const form=$(formId);const update=()=>{const bags=readBags(form,"bags_");const valid=Object.values(bags).every(n=>Number.isInteger(n)&&n>=0);const kg=bagsKg(bags);$(totalId).textContent=valid?kg.toFixed(3)+" كجم":"راجع الأعداد";return valid&&kg>0?kg:NaN};["25","50","100","200","500","1000"].forEach(k=>form.elements["bags_"+k].addEventListener("input",update));return update};
    $("sample-company-add").onclick=()=>{showForm(formPanel("sample-company-form","إضافة مخزون عينات للشركة",selectField("الصنف","product_id",ps.filter(x=>x.active).map(x=>({value:x.id,label:x.name})))+bagFields("bags_")+'<div class="field"><span>الإجمالي</span><strong id="sample-company-total">0.000 كجم</strong></div>'+field("ملاحظات","notes")+selectField("الحركة","direction",[{value:"in",label:"إضافة للمخزون"},{value:"out",label:"خصم / تسوية"}])));const form=$("sample-company-form"),update=bindBagsForm("sample-company-form","sample-company-total");form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form),kg=update();if(!Number.isFinite(kg))return toast("أدخل كميات صحيحة");try{await rpc("admin_adjust_sample_company_stock",{p_product_id:d.get("product_id"),p_bags:readBags(form,"bags_"),p_direction:d.get("direction"),p_notes:d.get("notes")||null});toast("تم تحديث مخزون عينات الشركة");render()}catch(x){fail(x)}}};
    $("sample-issue").onclick=()=>{showForm(formPanel("sample-issue-form","تسليم عينات لموزع",selectField("الموزع","distributor_id",ds.filter(x=>x.active).map(x=>({value:x.id,label:x.name})))+selectField("الصنف","product_id",ps.filter(x=>x.active).map(x=>({value:x.id,label:x.name})))+bagFields("bags_")+'<div class="field"><span>الإجمالي</span><strong id="sample-issue-total">0.000 كجم</strong></div>'+field("ملاحظات","notes")));const form=$("sample-issue-form"),update=bindBagsForm("sample-issue-form","sample-issue-total");form.onsubmit=async e=>{e.preventDefault();const d=new FormData(form),kg=update();if(!Number.isFinite(kg))return toast("أدخل كميات صحيحة");try{await rpc("admin_issue_sample_stock",{p_distributor_id:d.get("distributor_id"),p_product_id:d.get("product_id"),p_bags:readBags(form,"bags_"),p_notes:d.get("notes")||null});toast("تم تسليم العينات للموزع");render()}catch(x){fail(x)}}};
  }
  async function samples(){
    if(profile.role!=="distributor")return setContent('<div class="panel-card error">هذا القسم متاح للموزعين.</div>');
    const [bs,ss,cs,ps]=await Promise.all([
      rows("sample_stock_balances"),rows("samples"),rows("cafes"),rows("products")
    ]);
    const cn=Object.fromEntries(cs.map(x=>[x.id,x.name])),pn=Object.fromEntries(ps.map(x=>[x.id,x.name]));
    const body=ss.slice().sort((a,b)=>new Date(b.sample_date)-new Date(a.sample_date)).map(s=>'<tr><td>'+esc(cn[s.cafe_id]||"")+'</td><td>'+esc(s.sample_date)+'</td><td>'+esc(s.feedback||"-")+'</td><td>'+money(s.marketing_cost)+'</td></tr>').join("");
    const cards=bs.map(b=>{const counts=b.bag_counts||{};return '<article class="inventory-stock-card"><div class="inventory-stock-heading"><div><span class="inventory-stock-kicker">مخزون العينات</span><h3>'+esc(pn[b.product_id]||"")+'</h3></div><div class="inventory-stock-weight"><strong>'+qty(b.quantity)+'</strong><span>كجم</span></div></div>'+bagsTable(counts)+'</article>'}).join("");
    setContent(section("مخزون العينات",'<button id="new-sample" class="primary">تسجيل توزيع عينة</button>')+
      '<div class="inventory-stock-list">'+(cards||'<div class="empty">لا يوجد مخزون عينات معك حاليًا. اطلب من الإدارة تسليم عينات لك.</div>')+'</div>'+
      '<div class="panel-card"><h3>سجل العينات الموزعة على الكافيهات</h3>'+table(["الكافيه","التاريخ","التقييم / الملاحظات","تكلفة تسويقية"],body)+'</div>');
    $("new-sample").onclick=()=>{
      showForm(formPanel("sample-form","تسجيل عينة لكافيه",selectField("الكافيه","cafe_id",cs.filter(x=>x.active&&x.distributor_id===distributor.id).map(x=>({value:x.id,label:x.name})))+'<div class="sample-picker"></div>'+field("ملاحظات العينات","feedback")));
      const form=$("sample-form"),readLines=samplePicker(form.querySelector(".sample-picker"),bs,ps,distributor.id);
      handleSampleVisit(form,()=>({p_new_cafe:null,p_cafe_id:form.elements.cafe_id.value,p_lines:readLines(),p_feedback:form.elements.feedback.value||null}),()=>"تم تسجيل العينات");
    };
  }
  async function returnsPage(){
    const [rs,refunds,items,inv,ds,ps,qmov]=await Promise.all([
      rows("sales_returns"),rows("sales_return_refunds"),rows("sales_return_items"),
      rows("sales_invoices"),profile.role==="admin"?rows("distributors"):Promise.resolve([distributor]),rows("products"),rows("return_quarantine_movements")
    ]);
    const dn=Object.fromEntries(ds.map(x=>[x.id,x.name])),pn=Object.fromEntries(ps.map(x=>[x.id,x.name]));
    const refundByReturn=Object.fromEntries(refunds.map(x=>[x.return_id,x]));
    const remainingKg=(item)=>{const ms=qmov.filter(m=>m.return_item_id===item.id);const received=ms.filter(m=>m.movement_type==="received").reduce((a,m)=>a+Number(m.quantity),0);const done=ms.filter(m=>["released_to_company","released_to_distributor","damaged"].includes(m.movement_type)).reduce((a,m)=>a+Number(m.quantity),0);return Math.max(0,received-done)};
    const remainingBags=(item)=>{const ms=qmov.filter(m=>m.return_item_id===item.id),keys=["25","50","100","200","500","1000"],out={};keys.forEach(k=>{const got=ms.filter(m=>m.movement_type==="received").reduce((a,m)=>a+Number(m.bag_counts?.[k]||0),0),used=ms.filter(m=>["released_to_company","released_to_distributor","damaged"].includes(m.movement_type)).reduce((a,m)=>a+Number(m.bag_counts?.[k]||0),0);out[k]=Math.max(0,got-used)});return out};

    const body=rs.map(r=>{const rf=refundByReturn[r.id];return `<tr><td>#${r.return_number}</td><td>${money(items.filter(i=>i.return_id===r.id).reduce((a,i)=>a+Number(i.refund_amount),0))}</td><td>${esc(statusLabels[r.inspection_status]||r.inspection_status)}</td><td>${rf?(rf.delivered_at?"تم التسليم":rf.funded_at?"تم التمويل":"بانتظار التمويل"):"-"}</td><td>${profile.role==="admin"&&!rf?`<button data-allocate="${r.id}" class="secondary">تخصيص مبلغ الرد</button>`: ""}${profile.role==="admin"&&rf&&!rf.funded_at?`<button data-fund="${rf.id}" class="primary">تأكيد التمويل</button>`: ""}${profile.role==="admin"&&rf&&rf.funded_at&&!rf.delivered_at?`<button data-refund-delivered="${rf.id}" class="primary">تأكيد التسليم</button>`:""}</td></tr>`}).join("");
    setContent(section("المرتجعات",'<button id="new-return" class="primary">تسجيل مرتجع</button>')+table(["رقم المرتجع","قيمة الاسترداد","الفحص","حالة رد المبلغ","إجراء"],body)+
      (profile.role==="admin"?section("فحص المرتجعات",""):"")+
      (profile.role==="admin"?table(["الصنف","الكمية المرتجعة","المرتجع","إجراء"],items.map(i=>{const r=rs.find(x=>x.id===i.return_id);return `<tr><td>${esc(pn[i.product_id]||"")}</td><td>${qty(i.quantity)}</td><td>#${r?.return_number||""}</td><td><button data-inspect="${i.id}" class="secondary">تسوية المخزون</button></td></tr>`}).join("")):""));
    $("new-return").onclick=async()=>{
      const invOptions=inv.map(x=>({value:x.id,label:"#"+x.invoice_number+" · "+money(x.total_amount)}));
      showForm(formPanel("return-form","تسجيل مرتجع",selectField("الفاتورة","invoice_id",invOptions)+field("سبب المرتجع","reason")+field("ملاحظات","notes")));
      const form=$("return-form");
      form.insertAdjacentHTML("beforeend",'<div id="return-lines" class="form-grid"></div>');
      form.querySelector('[name="invoice_id"]').onchange=async e=>{
        try{
          const lines=await rows("sales_invoice_items");
          const selected=lines.filter(x=>x.invoice_id===e.target.value);
          $("return-lines").innerHTML=selected.map(x=>x.bag_counts
            ? `<div class="field"><strong>${esc(pn[x.product_id]||"صنف")} · مباع ${qty(x.quantity)} كجم</strong><div class="form-grid">${bagFields("return_"+x.id+"_")}</div><small>أدخل أعداد الأكياس المرتجعة بكل مقاس.</small></div>`
            : `<label class="field">${esc(pn[x.product_id]||"صنف")} · مباع ${qty(x.quantity)} كجم<input type="number" min="0" max="${x.quantity}" step="0.001" name="return_qty_${x.id}" placeholder="كمية المرتجع بالكجم"></label>`
          ).join("");
          form.dataset.lineIds=selected.map(x=>x.id).join(",");
          form.dataset.bagLineIds=selected.filter(x=>x.bag_counts).map(x=>x.id).join(",");
        }catch(x){fail(x)}
      };
      form.onsubmit=async e=>{
        e.preventDefault();const fd=new FormData(form);
        const ids=(form.dataset.lineIds||"").split(",").filter(Boolean);
        const bagIds=new Set((form.dataset.bagLineIds||"").split(",").filter(Boolean));
        const payload=ids.map(id=>bagIds.has(id)
          ? {invoice_item_id:id,bag_counts:readBags(form,"return_"+id+"_")}
          : {invoice_item_id:id,quantity:Number(fd.get("return_qty_"+id)||0)}
        ).filter(x=>x.bag_counts?bagsKg(x.bag_counts)>0:x.quantity>0);
        if(!payload.length)return toast("حدد كمية مرتجعة واحدة على الأقل");
        try{await rpc("record_sales_return",{p_invoice_id:fd.get("invoice_id"),p_items:payload,p_reason:fd.get("reason")||null,p_notes:fd.get("notes")||null});toast(profile.role==="admin"?"تم تسجيل المرتجع":"تم تسجيل المرتجع وإرساله للإدارة لتخصيص رد المبلغ");render()}catch(x){fail(x)}
      };
    };
    $("content").querySelectorAll("[data-allocate]").forEach(b=>b.onclick=async()=>{try{await rpc("fund_sales_return_refund",{p_return_id:b.dataset.allocate,p_notes:null});toast("تم تخصيص مبلغ رد المرتجع");render()}catch(x){fail(x)}});
    $("content").querySelectorAll("[data-fund]").forEach(b=>b.onclick=async()=>{try{await rpc("confirm_sales_return_refund_funding",{p_refund_id:b.dataset.fund});toast("تم تأكيد تمويل رد المبلغ");render()}catch(x){fail(x)}});
    $("content").querySelectorAll("[data-refund-delivered]").forEach(b=>b.onclick=async()=>{try{await rpc("confirm_sales_return_refund_delivery",{p_refund_id:b.dataset.refundDelivered});toast("تم تأكيد تسليم المبلغ للكافيه");render()}catch(x){fail(x)}});
    $("content").querySelectorAll("[data-inspect]").forEach(b=>b.onclick=()=>{
      const id=b.dataset.inspect;const item=items.find(x=>x.id===id);if(!item)return;
      const activeDistributors=ds.filter(d=>d.active!==false);
      const destinationOptions=activeDistributors.map(d=>({value:d.id,label:d.name}));
      showForm(formPanel("return-settlement-form","تسوية مخزون المرتجع", 
        selectField("مصير البضاعة","disposition",[
          {value:"released_to_company",label:"إرجاع إلى مخزون الشركة"},
          {value:"released_to_distributor",label:"تسليم إلى موزع آخر"},
          {value:"damaged",label:"بضاعة تالفة"}
        ])+
        '<div id="return-destination-wrap" class="hidden">'+selectField("الموزع المستلم","destination_distributor_id",destinationOptions)+'</div>'+
        (item.bag_counts
          ? bagFields("settle_")+'<p class="hint">التسوية تتم بأعداد الأكياس حسب المقاس، وليس بالوزن التقريبي.</p>'
          : field("الكمية المتبقية للتسوية (كجم)","quantity","number",`min="0.001" max="${remainingKg(item)}" step="0.001" value="${remainingKg(item)}" required`)+
            '<p class="hint">الكمية المتاحة في هذا البند: '+qty(item.quantity)+' كجم</p>')
      ,"تأكيد التسوية"));
      const form=$("return-settlement-form");
      if(item.bag_counts){const left=remainingBags(item);["25","50","100","200","500","1000"].forEach(k=>{form.elements["settle_"+k].value=left[k]})}
      const dispositionSelect=form.elements.disposition;
      const destinationWrap=$("return-destination-wrap");
      const destinationSelect=form.elements.destination_distributor_id;
      const updateDestination=()=>{
        const needsDistributor=dispositionSelect.value==="released_to_distributor";
        destinationWrap.classList.toggle("hidden",!needsDistributor);
        destinationSelect.required=needsDistributor;
        if(!needsDistributor)destinationSelect.value="";
      };
      dispositionSelect.addEventListener("change",updateDestination);
      updateDestination();
      form.onsubmit=async e=>{
        e.preventDefault();const fd=new FormData(form);
        const bags=item.bag_counts?readBags(form,"settle_"):null;
        const amount=bags?bagsKg(bags):Number(fd.get("quantity"));
        if(!Number.isFinite(amount)||amount<=0||amount>remainingKg(item)|| (bags&&(Object.values(bags).some(n=>!Number.isInteger(n)||n<0)||["25","50","100","200","500","1000"].some(k=>bags[k]>remainingBags(item)[k]))))return toast("أدخل أعدادًا لا تتجاوز المتبقي في العزل لكل مقاس");
        const disposition=fd.get("disposition");
        const destination=disposition==="released_to_distributor"?fd.get("destination_distributor_id"):null;
        if(disposition==="released_to_distributor"&&!destination)return toast("اختر الموزع المستلم");
        const submit=form.querySelector('button[type="submit"],button:not([type])');
        if(submit){submit.disabled=true;submit.textContent="جارٍ تنفيذ التسوية...";}
        try{
          if(bags) await rpc("process_return_quarantine_bags",{p_return_item_id:id,p_bags:bags,p_disposition:disposition,p_destination_distributor_id:destination,p_notes:null});
          else await rpc("process_return_quarantine",{p_return_item_id:id,p_quantity:amount,p_disposition:disposition,p_destination_distributor_id:destination,p_notes:null});
          toast("تمت تسوية كمية المرتجع");render();
        }catch(x){if(submit){submit.disabled=false;submit.textContent="تأكيد التسوية";}fail(x)}
      };
    });
  }
  async function finance(){
    const [inv,pay,rem,cs,ds,ps,lines,rsFinance,returnLinesFinance,refundRecords]=await Promise.all([rows("sales_invoices"),rows("cafe_payments"),profile.role==="admin"?rows("distributor_remittances"):Promise.resolve([]),rows("cafes"),rows("distributors"),rows("products"),rows("sales_invoice_items"),rows("sales_returns"),rows("sales_return_items"),profile.role==="admin"?rows("sales_return_refunds"):Promise.resolve([])]);
    const returnTotals=Object.fromEntries(rsFinance.map(r=>[r.id,returnLinesFinance.filter(x=>x.return_id===r.id).reduce((a,x)=>a+Number(x.refund_amount||0),0)]));
    const sales=inv.reduce((a,x)=>a+Number(x.total_amount),0),paid=pay.reduce((a,x)=>a+Number(x.amount),0);
    const grossRemitted=rem.reduce((a,x)=>a+Number(x.amount),0);
    const companyRefundOutflow=refundRecords.filter(x=>x.funded_at).reduce((a,x)=>a+Number(x.company_funded_amount||0),0);
    const netCompanyRemittances=grossRemitted-companyRefundOutflow;
    const cn=Object.fromEntries(cs.map(x=>[x.id,x])),dn=Object.fromEntries(ds.map(x=>[x.id,x.name])),pn=Object.fromEntries(ps.map(x=>[x.id,x.name]));
    setContent('<div class="cards"><div class="stat"><span>إجمالي فواتير البيع</span><strong>'+money(sales)+'</strong></div><div class="stat"><span>تحصيلات الكافيهات</span><strong>'+money(paid)+'</strong></div><div class="stat"><span>عدد الفواتير</span><strong>'+inv.length+'</strong></div><div class="stat"><span>توريدات الشركة الإجمالية</span><strong>'+money(grossRemitted)+'</strong></div><div class="stat"><span>تمويل رد المرتجعات</span><strong>'+money(companyRefundOutflow)+'</strong></div><div class="stat"><span>صافي توريدات الشركة بعد المرتجعات</span><strong>'+money(netCompanyRemittances)+'</strong></div></div>'+
      section("فواتير البيع",'<button id="add-payment" class="primary">تسجيل تحصيل كافيه</button>')+
      table(["رقم الفاتورة","الكافيه","الإجمالي","عمولة الموزع","صافي الشركة","التاريخ","PDF"],inv.map(i=>'<tr><td>#'+i.invoice_number+'</td><td>'+esc(cn[i.cafe_id]?.name||"-")+'</td><td>'+money(i.total_amount)+'</td><td>'+money(i.total_commission)+'</td><td>'+money(i.company_net)+'</td><td>'+new Date(i.invoice_date).toLocaleDateString("ar-EG")+'</td><td><button class="secondary" data-print-invoice="'+i.id+'">تحميل PDF</button></td></tr>').join(""))+
      section("فواتير المرتجعات","")+
      table(["رقم المرتجع","الكافيه","قيمة الاسترداد","التاريخ","PDF"],rsFinance.map(r=>'<tr><td>#'+r.return_number+'</td><td>'+esc(cn[r.cafe_id]?.name||"-")+'</td><td>'+money(returnTotals[r.id]||0)+'</td><td>'+new Date(r.return_date).toLocaleDateString("ar-EG")+'</td><td><button class="secondary" data-print-return="'+r.id+'">تحميل PDF</button></td></tr>').join("")));
    $("add-payment").onclick=async()=>{const cafes=await rows("cafes");showForm(formPanel("payment-form","تسجيل تحصيل",selectField("الكافيه","cafe_id",cafes.map(x=>({value:x.id,label:x.name})))+field("المبلغ","amount","number",'min="0.01" step="0.01"')+selectField("طريقة الدفع","payment_method",[{value:"cash",label:"نقدي"},{value:"instapay",label:"إنستاباي"},{value:"bank_transfer",label:"تحويل بنكي"},{value:"other",label:"أخرى"}])+selectField("تم التحصيل بواسطة","received_by",profile.role==="admin"?[{value:"distributor",label:"الموزع"},{value:"company",label:"الشركة"}]:[{value:"distributor",label:"الموزع"}])));$("payment-form").onsubmit=async e=>{e.preventDefault();let f=new FormData(e.target);try{await rpc("record_cafe_payment",{p_cafe_id:f.get("cafe_id"),p_amount:Number(f.get("amount")),p_payment_method:f.get("payment_method"),p_received_by:f.get("received_by")});toast("تم تسجيل التحصيل");render()}catch(x){fail(x)}}};
    const downloadInvoicePdf=async(html,filename)=>{
      const buttons=[...$("content").querySelectorAll("[data-print-invoice],[data-print-return]")];
      buttons.forEach(b=>b.disabled=true);
      let host;
      try{
        if(window.Capacitor?.isNativePlatform?.()){
          const nativePdf=window.APP_INVOICE_PDF||window.Capacitor?.Plugins?.InvoicePdf;
          if(!nativePdf?.print)throw new Error("مكوّن الطباعة الأصلي غير متاح. أعد تثبيت النسخة الأحدث من التطبيق.");
          await nativePdf.print({html,filename});
          toast("تم فتح نافذة طباعة أندرويد. اختر Save as PDF ثم احفظ الفاتورة.");
          return;
        }
        if(typeof html2pdf!=="function")throw new Error("مكتبة إنشاء PDF لم يتم تحميلها. تحقق من اتصال الإنترنت ثم أعد المحاولة.");
        host=document.createElement("div");host.id="pdf-render-host";host.innerHTML=html;
        host.style.cssText="position:fixed;left:0;top:0;width:780px;background:#fff;z-index:99999;opacity:1;pointer-events:none";
        document.body.appendChild(host);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        if(document.fonts?.ready)await document.fonts.ready;
        await Promise.all([...host.querySelectorAll("img")].map(img=>{
          if(img.complete)return Promise.resolve();
          return new Promise(resolve=>{img.onload=img.onerror=resolve;});
        }));
        const worker=html2pdf().set({filename,margin:8,image:{type:"jpeg",quality:.98},html2canvas:{
          scale:2,useCORS:true,allowTaint:false,backgroundColor:"#ffffff",logging:false,windowWidth:900,
          onclone:clonedDoc=>{
            const clonedHost=clonedDoc.querySelector("#pdf-render-host");
            const clonedInvoice=clonedHost?.firstElementChild;
            if(clonedHost)clonedHost.style.cssText="position:fixed;left:0;top:0;width:780px;background:#fff;z-index:99999;opacity:1;visibility:visible";
            if(clonedInvoice)clonedInvoice.style.cssText+=";display:block;visibility:visible;opacity:1;background:#fff;color:#222";
          }
        },jsPDF:{unit:"mm",format:"a4",orientation:"portrait"}}).from(host.firstElementChild).toCanvas();
        const canvas=await worker.get("canvas");
        if(!canvas||!canvas.width||!canvas.height)throw new Error("تعذر رسم الفاتورة إلى صورة. لم يتم إنشاء PDF.");
        const ctx=canvas.getContext("2d",{willReadFrequently:true});
        if(!ctx)throw new Error("تعذر فحص صورة الفاتورة قبل إنشاء PDF.");
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        const stride=Math.max(4,Math.floor((canvas.width*canvas.height)/12000)*4);
        let visiblePixels=0;
        for(let p=0;p<pixels.length;p+=stride){
          if(pixels[p]<245||pixels[p+1]<245||pixels[p+2]<245){visiblePixels++;if(visiblePixels>=8)break;}
        }
        if(visiblePixels<8)throw new Error("مرحلة تحويل الفاتورة إلى صورة أنتجت صفحة بيضاء. أوقفنا إنشاء PDF حتى لا نحفظ فاتورة فارغة.");
        await worker.toPdf();
        const pdf=await worker.get("pdf");
        if(!pdf||pdf.getNumberOfPages()<1)throw new Error("ملف PDF الناتج فارغ.");
        if(window.Capacitor?.isNativePlatform?.()){
          await window.APP_PDF_READY;
          if(!window.APP_FILESYSTEM?.writeFile)throw new Error("إضافة حفظ الملفات غير جاهزة. أغلق التطبيق وافتحه مجدداً.");
          const uri=pdf.output("datauristring"),base64=uri.substring(uri.indexOf(",")+1);
          if(!base64)throw new Error("تعذر تجهيز بيانات ملف PDF.");
          const saved=await window.APP_FILESYSTEM.writeFile({path:"ELHELW-COFFEE/"+filename,data:base64,directory:window.APP_FILESYSTEM_DIRECTORY.Cache,recursive:true});
          if(window.APP_SHARE?.share){
            await window.APP_SHARE.share({title:filename,text:"فاتورة بن الحلو - اختر تطبيق الملفات لحفظ نسخة على الجهاز",url:saved.uri,dialogTitle:"حفظ أو مشاركة الفاتورة"});
            toast("تم تجهيز الفاتورة. اختر تطبيق الملفات لحفظها على الجهاز.");
          }else{
            throw new Error("تم إنشاء الفاتورة داخل التطبيق لكن قائمة المشاركة غير متاحة. حدّث التطبيق ثم أعد المحاولة.");
          }
        }else{
          const blob=pdf.output("blob");
          if(!blob||blob.size<100)throw new Error("ملف PDF الناتج غير صالح.");
          const url=URL.createObjectURL(blob),a=document.createElement("a");
          a.href=url;a.download=filename;a.target="_blank";a.rel="noopener";
          document.body.appendChild(a);a.click();a.remove();
          setTimeout(()=>URL.revokeObjectURL(url),60000);
          toast("تم تجهيز تنزيل ملف PDF");
        }
      }catch(err){console.error("Invoice PDF error:",err);toast("فشل تحميل PDF: "+((window.elhelwErrorMessage?.(err)||err?.message)||"خطأ غير معروف"))}
      finally{host?.remove();buttons.forEach(b=>b.disabled=false)}
    };
    $("content").querySelectorAll("[data-print-invoice]").forEach(btn=>btn.onclick=async()=>{const i=inv.find(x=>x.id===btn.dataset.printInvoice),cafe=cn[i.cafe_id]||{},detail=lines.filter(x=>x.invoice_id===i.id);
      const itemRows=detail.map(x=>'<tr><td>'+esc(pn[x.product_id]||"-")+'</td><td>'+(x.bag_counts?esc(bagsLabel(x.bag_counts)):"تفاصيل الأكياس غير متاحة")+'</td><td>'+qty(x.quantity)+' كجم</td><td>'+money(x.unit_price)+'</td><td>'+money(x.line_total)+'</td><td>'+money(x.commission_amount)+'</td><td>'+money(x.company_net)+'</td></tr>').join("");
      const html='<div dir="rtl" style="font-family:Arial,sans-serif;color:#222;background:#fff;padding:24px;width:740px"><div style="text-align:center;margin-bottom:18px"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20906%20669%22%3E%3Cpath%20fill%3D%22%23F9A51A%22%20fill-rule%3D%22evenodd%22%20d%3D%22M636%2C176%20L626%2C180%20L617%2C188%20L612%2C198%20L611%2C212%20L615%2C223%20L622%2C231%20L628%2C235%20L634%2C237%20L648%2C238%20L658%2C235%20L669%2C226%20L674%2C216%20L675%2C202%20L671%2C191%20L663%2C182%20L650%2C176ZM475%2C44%20L463%2C49%20L453%2C60%20L450%2C68%20L450%2C82%20L455%2C93%20L465%2C102%20L477%2C106%20L487%2C106%20L500%2C101%20L508%2C93%20L513%2C83%20L514%2C72%20L512%2C64%20L509%2C58%20L503%2C51%20L492%2C45ZM365%2C24%20L365%2C208%20L366%2C209%20L366%2C216%20L367%2C217%20L368%2C227%20L372%2C239%20L380%2C254%20L392%2C266%20L406%2C274%20L427%2C280%20L453%2C281%20L454%2C282%20L528%2C281%20L529%2C280%20L541%2C279%20L554%2C275%20L572%2C265%20L581%2C256%20L589%2C243%20L596%2C220%20L597%2C205%20L598%2C204%20L598%2C165%20L602%2C160%20L670%2C160%20L676%2C157%20L678%2C153%20L678%2C25%20L677%2C23%20L673%2C20%20L617%2C20%20L612%2C24%20L612%2C55%20L617%2C60%20L635%2C60%20L636%2C61%20L636%2C115%20L632%2C119%20L603%2C119%20L599%2C116%20L598%2C111%20L598%2C26%20L592%2C20%20L563%2C20%20L557%2C25%20L557%2C34%20L556%2C35%20L556%2C170%20L557%2C171%20L557%2C197%20L556%2C198%20L556%2C210%20L550%2C223%20L539%2C234%20L522%2C241%20L508%2C241%20L507%2C242%20L453%2C241%20L433%2C236%20L423%2C231%20L415%2C223%20L411%2C216%20L407%2C204%20L407%2C197%20L406%2C196%20L406%2C27%20L400%2C20%20L369%2C20ZM903%2C22%20L896%2C17%20L862%2C17%20L859%2C18%20L855%2C22%20L853%2C27%20L853%2C146%20L829%2C163%20L826%2C162%20L803%2C146%20L803%2C26%20L802%2C23%20L795%2C17%20L760%2C17%20L756%2C19%20L752%2C25%20L752%2C170%20L753%2C173%20L756%2C176%20L781%2C194%20L756%2C211%20L752%2C216%20L752%2C443%20L754%2C446%20L781%2C466%20L778%2C470%20L766%2C478%20L700%2C478%20L699%2C477%20L699%2C381%20L698%2C380%20L697%2C365%20L693%2C352%20L685%2C337%20L678%2C329%20L664%2C320%20L651%2C316%20L393%2C316%20L392%2C317%20L381%2C318%20L366%2C324%20L360%2C328%20L349%2C340%20L344%2C350%20L344%2C353%20L341%2C360%20L340%2C373%20L339%2C374%20L339%2C393%20L341%2C393%20L341%2C386%20L346%2C377%20L350%2C373%20L359%2C368%20L627%2C368%20L636%2C373%20L640%2C377%20L645%2C387%20L645%2C460%20L643%2C465%20L636%2C473%20L627%2C478%20L287%2C478%20L284%2C475%20L284%2C28%20L281%2C22%20L275%2C18%20L242%2C18%20L239%2C19%20L234%2C24%20L232%2C30%20L232%2C89%20L233%2C90%20L233%2C473%20L232%2C476%20L229%2C478%20L160%2C478%20L159%2C477%20L159%2C344%20L158%2C343%20L158%2C332%20L154%2C318%20L151%2C312%20L144%2C304%20L136%2C299%20L126%2C296%20L38%2C296%20L23%2C300%20L13%2C306%20L8%2C311%20L3%2C320%20L0%2C334%20L0%2C492%20L1%2C493%20L2%2C504%20L7%2C515%20L18%2C525%20L35%2C530%20L107%2C530%20L108%2C531%20L108%2C596%20L111%2C606%20L118%2C618%20L128%2C627%20L135%2C631%20L144%2C634%20L158%2C635%20L158%2C531%20L159%2C530%20L779%2C530%20L787%2C527%20L824%2C500%20L828%2C499%20L849%2C514%20L854%2C516%20L854%2C572%20L857%2C585%20L862%2C595%20L873%2C606%20L884%2C612%20L894%2C615%20L904%2C615%20L904%2C492%20L903%2C489%20L873%2C466%20L902%2C445%20L904%2C441%20L904%2C221%20L899%2C210%20L876%2C195%20L879%2C191%20L901%2C176%20L904%2C171%20L904%2C24ZM69%2C347%20L92%2C347%20L103%2C355%20L107%2C363%20L108%2C368%20L108%2C478%20L107%2C479%20L52%2C479%20L51%2C478%20L51%2C367%20L53%2C360%20L56%2C355%20L62%2C350ZM827%2C225%20L829%2C225%20L853%2C242%20L853%2C416%20L829%2C434%20L826%2C434%20L806%2C419%20L803%2C418%20L803%2C242Z%22%2F%3E%3C%2Fsvg%3E" style="max-width:240px;max-height:110px;object-fit:contain"><h2 style="color:#603b24">فاتورة مبيعات</h2></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:18px 0;padding:14px;background:#f7f3ef"><div><b>رقم الفاتورة:</b> #'+i.invoice_number+'</div><div><b>التاريخ:</b> '+new Date(i.invoice_date).toLocaleString("ar-EG")+'</div><div><b>الكافيه:</b> '+esc(cafe.name||"-")+'</div><div><b>رقم الكافيه:</b> '+esc(cafe.phone||"-")+'</div><div><b>العنوان:</b> '+esc(cafe.address||"-")+'</div><div><b>الموزع:</b> '+esc(dn[i.distributor_id]||"-")+'</div></div><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th>الصنف</th><th>الأكياس</th><th>الوزن</th><th>سعر الكيلو</th><th>الإجمالي</th><th>العمولة</th><th>صافي الشركة</th></tr></thead><tbody>'+itemRows+'</tbody></table><div style="margin-top:18px;width:300px;margin-right:auto"><div>إجمالي الفاتورة: '+money(i.total_amount)+'</div><div>عمولة الموزع: '+money(i.total_commission)+'</div><div>صافي الشركة: '+money(i.company_net)+'</div></div><p style="text-align:center;margin-top:35px">شكراً لثقتكم في بن الحلو</p></div>';
      await downloadInvoicePdf(html,"ELHELW-SALES-INVOICE-"+i.invoice_number+".pdf");
    });
    $("content").querySelectorAll("[data-print-return]").forEach(btn=>btn.onclick=async()=>{
      const r=rsFinance.find(x=>x.id===btn.dataset.printReturn),cafe=cn[r.cafe_id]||{},detail=returnLinesFinance.filter(x=>x.return_id===r.id);
      const trs=detail.map(x=>'<tr><td>'+esc(pn[x.product_id]||"-")+'</td><td>'+(x.bag_counts?esc(bagsLabel(x.bag_counts)):"تفاصيل الأكياس غير متاحة")+'</td><td>'+qty(x.quantity)+' كجم</td><td>'+money(x.refund_amount)+'</td></tr>').join("");
      const html='<div dir="rtl" style="font-family:Arial,sans-serif;color:#222;background:#fff;padding:24px;width:740px"><div style="text-align:center;margin-bottom:18px"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20906%20669%22%3E%3Cpath%20fill%3D%22%23F9A51A%22%20fill-rule%3D%22evenodd%22%20d%3D%22M636%2C176%20L626%2C180%20L617%2C188%20L612%2C198%20L611%2C212%20L615%2C223%20L622%2C231%20L628%2C235%20L634%2C237%20L648%2C238%20L658%2C235%20L669%2C226%20L674%2C216%20L675%2C202%20L671%2C191%20L663%2C182%20L650%2C176ZM475%2C44%20L463%2C49%20L453%2C60%20L450%2C68%20L450%2C82%20L455%2C93%20L465%2C102%20L477%2C106%20L487%2C106%20L500%2C101%20L508%2C93%20L513%2C83%20L514%2C72%20L512%2C64%20L509%2C58%20L503%2C51%20L492%2C45ZM365%2C24%20L365%2C208%20L366%2C209%20L366%2C216%20L367%2C217%20L368%2C227%20L372%2C239%20L380%2C254%20L392%2C266%20L406%2C274%20L427%2C280%20L453%2C281%20L454%2C282%20L528%2C281%20L529%2C280%20L541%2C279%20L554%2C275%20L572%2C265%20L581%2C256%20L589%2C243%20L596%2C220%20L597%2C205%20L598%2C204%20L598%2C165%20L602%2C160%20L670%2C160%20L676%2C157%20L678%2C153%20L678%2C25%20L677%2C23%20L673%2C20%20L617%2C20%20L612%2C24%20L612%2C55%20L617%2C60%20L635%2C60%20L636%2C61%20L636%2C115%20L632%2C119%20L603%2C119%20L599%2C116%20L598%2C111%20L598%2C26%20L592%2C20%20L563%2C20%20L557%2C25%20L557%2C34%20L556%2C35%20L556%2C170%20L557%2C171%20L557%2C197%20L556%2C198%20L556%2C210%20L550%2C223%20L539%2C234%20L522%2C241%20L508%2C241%20L507%2C242%20L453%2C241%20L433%2C236%20L423%2C231%20L415%2C223%20L411%2C216%20L407%2C204%20L407%2C197%20L406%2C196%20L406%2C27%20L400%2C20%20L369%2C20ZM903%2C22%20L896%2C17%20L862%2C17%20L859%2C18%20L855%2C22%20L853%2C27%20L853%2C146%20L829%2C163%20L826%2C162%20L803%2C146%20L803%2C26%20L802%2C23%20L795%2C17%20L760%2C17%20L756%2C19%20L752%2C25%20L752%2C170%20L753%2C173%20L756%2C176%20L781%2C194%20L756%2C211%20L752%2C216%20L752%2C443%20L754%2C446%20L781%2C466%20L778%2C470%20L766%2C478%20L700%2C478%20L699%2C477%20L699%2C381%20L698%2C380%20L697%2C365%20L693%2C352%20L685%2C337%20L678%2C329%20L664%2C320%20L651%2C316%20L393%2C316%20L392%2C317%20L381%2C318%20L366%2C324%20L360%2C328%20L349%2C340%20L344%2C350%20L344%2C353%20L341%2C360%20L340%2C373%20L339%2C374%20L339%2C393%20L341%2C393%20L341%2C386%20L346%2C377%20L350%2C373%20L359%2C368%20L627%2C368%20L636%2C373%20L640%2C377%20L645%2C387%20L645%2C460%20L643%2C465%20L636%2C473%20L627%2C478%20L287%2C478%20L284%2C475%20L284%2C28%20L281%2C22%20L275%2C18%20L242%2C18%20L239%2C19%20L234%2C24%20L232%2C30%20L232%2C89%20L233%2C90%20L233%2C473%20L232%2C476%20L229%2C478%20L160%2C478%20L159%2C477%20L159%2C344%20L158%2C343%20L158%2C332%20L154%2C318%20L151%2C312%20L144%2C304%20L136%2C299%20L126%2C296%20L38%2C296%20L23%2C300%20L13%2C306%20L8%2C311%20L3%2C320%20L0%2C334%20L0%2C492%20L1%2C493%20L2%2C504%20L7%2C515%20L18%2C525%20L35%2C530%20L107%2C530%20L108%2C531%20L108%2C596%20L111%2C606%20L118%2C618%20L128%2C627%20L135%2C631%20L144%2C634%20L158%2C635%20L158%2C531%20L159%2C530%20L779%2C530%20L787%2C527%20L824%2C500%20L828%2C499%20L849%2C514%20L854%2C516%20L854%2C572%20L857%2C585%20L862%2C595%20L873%2C606%20L884%2C612%20L894%2C615%20L904%2C615%20L904%2C492%20L903%2C489%20L873%2C466%20L902%2C445%20L904%2C441%20L904%2C221%20L899%2C210%20L876%2C195%20L879%2C191%20L901%2C176%20L904%2C171%20L904%2C24ZM69%2C347%20L92%2C347%20L103%2C355%20L107%2C363%20L108%2C368%20L108%2C478%20L107%2C479%20L52%2C479%20L51%2C478%20L51%2C367%20L53%2C360%20L56%2C355%20L62%2C350ZM827%2C225%20L829%2C225%20L853%2C242%20L853%2C416%20L829%2C434%20L826%2C434%20L806%2C419%20L803%2C418%20L803%2C242Z%22%2F%3E%3C%2Fsvg%3E" style="max-width:240px;max-height:110px;object-fit:contain"><h2 style="color:#603b24">فاتورة مرتجع</h2></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px;background:#f7f3ef"><div><b>رقم المرتجع:</b> #'+r.return_number+'</div><div><b>التاريخ:</b> '+new Date(r.return_date).toLocaleString("ar-EG")+'</div><div><b>الكافيه:</b> '+esc(cafe.name||"-")+'</div><div><b>الهاتف:</b> '+esc(cafe.phone||"-")+'</div><div><b>العنوان:</b> '+esc(cafe.address||"-")+'</div><div><b>الموزع:</b> '+esc(dn[r.distributor_id]||"-")+'</div><div><b>السبب:</b> '+esc(r.reason||"-")+'</div></div><table style="width:100%;border-collapse:collapse;margin-top:18px;font-size:12px"><thead><tr><th>الصنف</th><th>الأكياس</th><th>الوزن</th><th>قيمة الاسترداد</th></tr></thead><tbody>'+trs+'</tbody></table><h3 style="text-align:left">إجمالي الاسترداد: '+money(returnTotals[r.id]||0)+'</h3></div>';
      await downloadInvoicePdf(html,"ELHELW-RETURN-INVOICE-"+r.return_number+".pdf");
    });
    if(profile.role==="admin"){
      $("content").insertAdjacentHTML("afterbegin",'<div class="panel-card"><h3>تسجيل توريد من الموزع للشركة</h3><form id="remit-form" class="form-grid">'+selectField("الموزع","distributor_id",ds.map(x=>({value:x.id,label:x.name})))+field("المبلغ","amount","number",'min="0.01" step="0.01" required')+selectField("طريقة الدفع","payment_method",[{value:"cash",label:"نقدي"},{value:"instapay",label:"InstaPay"},{value:"bank_transfer",label:"تحويل بنكي"}])+field("رقم مرجعي","reference")+'</form><button id="save-remit" class="primary">حفظ التوريد</button></div>');
      $("save-remit").onclick=async()=>{const f=new FormData($("remit-form"));try{await rpc("record_distributor_remittance",{p_distributor_id:f.get("distributor_id"),p_amount:Number(f.get("amount")),p_payment_method:f.get("payment_method"),p_reference:f.get("reference")||null,p_notes:null});toast("تم تسجيل التوريد");render()}catch(x){fail(x)}};
    }else{
      $("content").insertAdjacentHTML("afterbegin",'<div class="panel-card"><h3>تسليم تحصيلات الشركة</h3><form id="remit-form" class="form-grid">'+field("المبلغ","amount","number",'min="0.01" step="0.01" required')+selectField("طريقة الدفع","payment_method",[{value:"cash",label:"نقدي"},{value:"instapay",label:"InstaPay"},{value:"bank_transfer",label:"تحويل بنكي"}])+field("رقم مرجعي","reference")+'</form><button id="save-remit" class="primary">تسجيل التوريد</button></div>');
      $("save-remit").onclick=async()=>{const f=new FormData($("remit-form"));try{await rpc("record_distributor_remittance",{p_distributor_id:null,p_amount:Number(f.get("amount")),p_payment_method:f.get("payment_method"),p_reference:f.get("reference")||null,p_notes:null});toast("تم تسجيل التوريد");render()}catch(x){fail(x)}};
    }
  }

  async function profilePage(){
    const avatarUrl=await signedAvatarUrl(profile.avatar_path).catch(()=> "");
    const photo=avatarUrl?'<img class="profile-photo" src="'+avatarUrl+'" alt="الصورة الشخصية">':'<div class="profile-photo profile-photo-empty">👤</div>';
    const required=profile.role==="distributor";
    setContent(section("الملف الشخصي","")+
      (!profileComplete()?'<div class="panel-card profile-required-notice"><strong>لازم تكمل ملفك الشخصي قبل استخدام باقي أقسام التطبيق.</strong><p class="hint">مطلوب اسم حساب وصورة شخصية. رقم البطاقة مطلوب للموزّع فقط، والاسم الثلاثي في البطاقة يُحفظ في خانة منفصلة.</p></div>':'')+
      '<div class="profile-grid">'+
        '<section class="panel-card profile-avatar-card"><h3>الصورة الشخصية</h3>'+photo+
          '<p class="hint">الصيغ المدعومة JPG وPNG وWebP، بحد أقصى 3 ميجابايت.</p>'+
          '<input id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp">'+
          '<button id="upload-avatar" class="primary" type="button">رفع / تغيير الصورة</button>'+
          ''+
        '</section>'+
        '<section class="panel-card profile-email-card"><h3>البريد الإلكتروني</h3><p id="profile-email-value" dir="ltr" style="overflow-wrap:anywhere">'+esc(sessionUser.email||"غير متاح")+'</p><button id="copy-profile-email" class="secondary" type="button" '+(sessionUser.email?"":"disabled")+'>نسخ الإيميل</button><p class="hint">هذا هو البريد الإلكتروني المرتبط بحساب تسجيل الدخول.</p></section>'+
        '<section class="panel-card"><h3>البيانات الشخصية</h3>'+
          formPanel("profile-details-form","تعديل بيانات الحساب",
            field("الاسم الثنائي (اسم الحساب الظاهر في التطبيق)","full_name","text",'required maxlength="120" autocomplete="name" placeholder="مثال: أحمد إيهاب"')+field("الاسم الثلاثي كما في البطاقة (يظهر للأدمن في دليل الأفراد فقط)","legal_full_name","text",'maxlength="160" autocomplete="off" placeholder="كما هو مكتوب في البطاقة" '+(required?"required":""))+
            field("رقم الهاتف (اختياري)","phone","tel",'inputmode="tel" maxlength="30" autocomplete="tel" placeholder="مثال: 01012345678"')+
            field("رقم البطاقة الشخصية"+(required?" (إجباري)":" (اختياري)"),"national_id","text",'inputmode="numeric" maxlength="14" minlength="14" pattern="[0-9]{14}" autocomplete="off" '+(required?"required":""))+
            '<p class="hint">'+(required?"الاسم الثنائي هو اسم الحساب الظاهر أعلى التطبيق وفي دليل الأفراد. الاسم الثلاثي يُحفظ منفصلًا ويظهر للأدمن فقط في بطاقة الشخص داخل دليل الأفراد. رقم البطاقة 14 رقمًا.":"الاسم الثنائي هو اسم الحساب الظاهر في التطبيق. الاسم الثلاثي يُحفظ منفصلًا ويظهر للأدمن فقط في بطاقة الشخص داخل دليل الأفراد.")+'</p>'
          )+
        '</section>'+
        '<section class="panel-card profile-password-card"><h3>تغيير كلمة المرور</h3>'+
          formPanel("profile-password-form","تحديث كلمة مرور الحساب",
            field("كلمة المرور الحالية","current_password","password",'required autocomplete="current-password"')+
            field("كلمة المرور الجديدة","new_password","password",'required minlength="8" autocomplete="new-password"')+
            field("تأكيد كلمة المرور الجديدة","confirm_password","password",'required minlength="8" autocomplete="new-password"')
          ,"تغيير كلمة المرور")+
          '<p class="hint">سيتم التحقق من كلمة المرور الحالية قبل حفظ الجديدة.</p>'+
        '</section>'+
      '</div>');
    const copyEmailButton=$("copy-profile-email");
    if(copyEmailButton)copyEmailButton.onclick=async()=>{
      const email=sessionUser.email||"";
      if(!email)return toast("لا يوجد بريد إلكتروني مسجل لهذا الحساب");
      try{await navigator.clipboard.writeText(email);toast("تم نسخ البريد الإلكتروني");}
      catch(error){toast("تعذر النسخ من هذا الجهاز");}
    };
    const details=$("profile-details-form");
    details.elements.full_name.value=profile.full_name||"";
    details.elements.legal_full_name.value=profile.legal_full_name||"";
    details.elements.national_id.value=profile.national_id||"";
    details.elements.phone.value=profile.phone||"";
    details.onsubmit=async e=>{
      e.preventDefault();
      const data=new FormData(details);
      const fullName=String(data.get("full_name")||"").trim();
      const legalFullName=String(data.get("legal_full_name")||"").trim();
      const nationalId=String(data.get("national_id")||"").trim();
      const phone=String(data.get("phone")||"").trim();
      if(!fullName)return toast("اكتب اسم الحساب");
      if(required&&!legalFullName)return toast("اكتب الاسم الثلاثي كما في البطاقة");
      if(required && !/^\d{14}$/.test(nationalId))return toast("رقم البطاقة يجب أن يتكون من 14 رقمًا");
      if(nationalId && !/^\d{14}$/.test(nationalId))return toast("رقم البطاقة يجب أن يتكون من 14 رقمًا");
      const btn=details.querySelector('button[type="submit"],button:not([type])');if(btn)btn.disabled=true;
      try{
        const {error}=await sb.rpc("update_my_profile",{p_full_name:fullName,p_national_id:nationalId||null,p_legal_full_name:legalFullName||null,p_phone:phone||null});
        if(error)throw error;
        profile.full_name=fullName;profile.legal_full_name=legalFullName||null;profile.national_id=nationalId||null;profile.phone=phone||null;
        if(distributor)distributor.name=fullName;
        $("welcome-title").textContent="أهلاً "+fullName;
        await refreshUserArea();
        toast("تم حفظ بيانات الملف الشخصي");
        await render();
      }catch(error){if(btn)btn.disabled=false;fail(error)}
    };
    const passwordForm=$("profile-password-form");
    passwordForm.onsubmit=async e=>{
      e.preventDefault();
      const data=new FormData(passwordForm);
      const current=String(data.get("current_password")||"");
      const next=String(data.get("new_password")||"");
      const confirmPassword=String(data.get("confirm_password")||"");
      if(next.length<8)return toast("كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف");
      if(next!==confirmPassword)return toast("تأكيد كلمة المرور غير مطابق");
      if(next===current)return toast("اختر كلمة مرور مختلفة عن الحالية");
      const btn=passwordForm.querySelector('button[type="submit"],button:not([type])');if(btn)btn.disabled=true;
      try{
        const {error:verifyError}=await sb.auth.signInWithPassword({email:sessionUser.email,password:current});
        if(verifyError)throw new Error("كلمة المرور الحالية غير صحيحة");
        const {error:updateError}=await sb.auth.updateUser({password:next});
        if(updateError)throw updateError;
        passwordForm.reset();
        toast("تم تغيير كلمة المرور بنجاح");
      }catch(error){fail(error)}
      finally{if(btn)btn.disabled=false}
    };
    $("upload-avatar").onclick=async()=>{
      const file=$("avatar-file").files?.[0];
      if(!file)return toast("اختر صورة أولاً");
      const allowed=["image/jpeg","image/png","image/webp"];
      if(!allowed.includes(file.type))return toast("اختر صورة JPG أو PNG أو WebP");
      if(file.size>3*1024*1024)return toast("حجم الصورة يجب ألا يتجاوز 3 ميجابايت");
      const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[file.type];
      const path=sessionUser.id+"/"+Date.now()+"."+ext;
      const button=$("upload-avatar");button.disabled=true;
      try{
        const {error:uploadError}=await sb.storage.from("profile-avatars").upload(path,file,{cacheControl:"3600",upsert:false,contentType:file.type});
        if(uploadError)throw uploadError;
        const oldPath=profile.avatar_path;
        const {error:updateError}=await sb.from("profiles").update({avatar_path:path}).eq("id",sessionUser.id);
        if(updateError){await sb.storage.from("profile-avatars").remove([path]);throw updateError}
        profile.avatar_path=path;
        if(oldPath)await sb.storage.from("profile-avatars").remove([oldPath]);
        await refreshUserArea();
        renderTabs();
        toast("تم تحديث الصورة الشخصية");
        await render();
      }catch(error){button.disabled=false;fail(error)}
    };
    // الصورة إلزامية؛ يمكن تغييرها فقط ولا يمكن إزالتها.
  }

  $("login-form").onsubmit=async e=>{e.preventDefault();$("login-error").textContent="";let {error}=await sb.auth.signInWithPassword({email:$("email").value,password:$("password").value});if(error){$("login-error").textContent=(window.elhelwErrorMessage?.(error)||error.message);return}location.reload()};
  boot().catch(fail);
})();
// Android build trigger: invoice/admin/product/stock updates.
