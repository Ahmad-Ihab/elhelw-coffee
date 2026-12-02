import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { JWT } from "npm:google-auth-library@9.15.1";
import { readCentralStock } from "../woocommerce-stock-read/central-stock.mjs";

Deno.serve(async req => {
  const candidate = req.headers.get("X-Stock-Monitor") || "";
  if (req.method !== "POST" || !/^[0-9a-f]{64}$/.test(candidate)) return new Response("Forbidden", { status: 403 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const auth = await db.rpc("authorize_stock_monitor", { candidate });
  if (auth.data !== true) return new Response("Forbidden", { status: 403 });

  let scanOk = false;
  try {
    const response = await fetch("https://elhelwcoffee.com/wp-json/elhelw/v1/app-inventory", {
      headers: { "X-Elhelw-Inventory-Key": Deno.env.get("ELHELW_INVENTORY_KEY")!, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw Error("Inventory unavailable");
    const snapshot = readCentralStock(await response.json());
    const scan = await db.rpc("process_online_stock_snapshot", {sample_time:snapshot.fetched_at,products:snapshot.products});
    if (scan.error) throw scan.error;
    scanOk = true;
  } catch { console.error("Online stock scan failed"); }

  try {
    const batch = await db.rpc("claim_stock_alert_pushes");
    if (batch.error) throw batch.error;
    const jobs = batch.data || [];
    if (jobs.length) {
      const account = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT")!);
      const jwt = new JWT({email:account.client_email,key:account.private_key,scopes:["https://www.googleapis.com/auth/firebase.messaging"]});
      const access = await jwt.getAccessToken();
      const delivered = [];
      for (let start=0; start<jobs.length; start+=10) {
        const results = await Promise.allSettled(jobs.slice(start,start+10).map(async job => {
          const { name, grams, available } = job.item;
          const en = job.device_language === "en";
          const title = en ? "Online stock alert" : "تنبيه مخزون الأونلاين";
          const body = en ? name+" · "+grams+" g — "+available+" packs available" : name+" · "+grams+" جم — المتاح "+available+" عبوة";
          const res = await fetch("https://fcm.googleapis.com/v1/projects/"+account.project_id+"/messages:send", {
            method:"POST",headers:{Authorization:"Bearer "+access.token,"Content-Type":"application/json"},
            body:JSON.stringify({message:{token:job.device_token,notification:{title,body},
              android:{priority:"high",notification:{tag:job.notice_id}},data:{screen:"onlineStock",noticeId:job.notice_id}}}),
            signal:AbortSignal.timeout(8000)
          });
          if (res.ok) return job.delivery_id;
          const failure = await res.json();
          if (failure.error?.details?.some((detail:{errorCode?:string})=>detail.errorCode==="UNREGISTERED")) {
            const removal=await db.from("push_devices").delete().eq("token",job.device_token);
            if (!removal.error) return job.delivery_id;
          }
          throw Error("FCM delivery pending");
        }));
        for (const result of results) if(result.status==="fulfilled") delivered.push(result.value);
      }
      const ack = await db.rpc("finish_stock_alert_pushes",{delivered});
      if (ack.error || delivered.length<jobs.length) throw Error("Delivery retry pending");
    }
    return Response.json({scanOk},{status:scanOk?200:502});
  } catch { return new Response("Delivery retry pending",{status:503}); }
});
