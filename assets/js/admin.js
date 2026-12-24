const ready =
  typeof SUPABASE_URL !== "undefined" &&
  typeof SUPABASE_ANON_KEY !== "undefined" &&
  !SUPABASE_URL.includes("PASTE_") &&
  !SUPABASE_ANON_KEY.includes("PASTE_") &&
  SUPABASE_URL.trim() !== "" &&
  SUPABASE_ANON_KEY.trim() !== "";

const status=document.getElementById("adminStatus");
const authStatus=document.getElementById("adminAuthStatus");
const loginCard=document.getElementById("adminLogin");
const loginFields=document.getElementById("adminLoginFields");
const loginEmail=document.getElementById("adminEmail");
const resetVerification=document.getElementById("adminResetVerification");
const passwordSetup=document.getElementById("adminPasswordSetup");
const passwordStatus=document.getElementById("adminPasswordStatus");
const workspace=document.getElementById("adminWorkspace");
const tableInput=document.getElementById("tableInput");
const seatInput=document.getElementById("seatInput");
const seatingCapacities =
  typeof weddingConfig !== "undefined" && Array.isArray(weddingConfig.tableCapacities)
    ? weddingConfig.tableCapacities
    : [13, 24, 13];

function updateSeatLimit(){
  const tableNumber=Number(tableInput.value);
  const capacity=seatingCapacities[tableNumber-1];
  seatInput.max=capacity || Math.max(...seatingCapacities);
  seatInput.placeholder=capacity ? `Seat 1-${capacity}` : "Seat for table";
}

tableInput.addEventListener("input",updateSeatLimit);
updateSeatLimit();

let sb=null;
let authVersion=0;
let guestLoadVersion=0;
let photoLoadVersion=0;
const photoDownloadUrls=new Set();

const authLink=new URLSearchParams(window.location.hash.slice(1));
let settingPassword=authLink.has("access_token")&&["invite","recovery"].includes(authLink.get("type"));
let recoveryToken=authLink.get("type")==="recovery"?authLink.get("token_hash"):null;
const expiredLinkMessage="This email link is invalid or has expired. Request a new reset link and open only the newest email.";
if(recoveryToken){
  const cleanUrl=new URL(window.location.href);
  cleanUrl.hash="";
  window.history.replaceState(null,"",cleanUrl);
  loginFields.hidden=true;
  resetVerification.hidden=false;
}else if(authLink.has("error_code")){
  authStatus.textContent=expiredLinkMessage;
}

if(!ready){
  authStatus.textContent="Supabase is not configured for this site.";
}else{
  sb=supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange((event,session)=>{
    if(event==="PASSWORD_RECOVERY")settingPassword=true;
    if(["INITIAL_SESSION","SIGNED_IN","SIGNED_OUT","PASSWORD_RECOVERY"].includes(event)){
      setTimeout(()=>showAdminIfAuthorized(session),0);
    }
  });
}

document.getElementById("adminSignIn").addEventListener("click",async()=>{
  if(!sb)return;
  authStatus.textContent="Signing in…";
  const {error}=await sb.auth.signInWithPassword({
    email:loginEmail.value.trim(),
    password:document.getElementById("adminPassword").value
  });
  if(error)authStatus.textContent=error.code==="invalid_credentials"
    ? "Email or password incorrect. Use the email invited to the admin gallery, or send a password reset link."
    : error.message;
});

const resetPasswordButton=document.getElementById("adminResetPassword");
resetPasswordButton.addEventListener("click",async()=>{
  if(!sb)return;
  const email=loginEmail.value.trim();
  if(!email||!loginEmail.checkValidity()){
    authStatus.textContent="Enter your admin email address first.";
    loginEmail.focus();
    return;
  }

  resetPasswordButton.disabled=true;
  authStatus.textContent="Requesting a reset link…";
  try{
    const redirectTo=new URL("admin.html",window.location.href).href;
    const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo});
    authStatus.textContent=error
      ? error.message
      : "If the address has an account, a reset link will be sent. Check your inbox and spam folder and open only the newest email.";
  }catch{
    authStatus.textContent="Couldn't request a reset link. Please try again.";
  }finally{
    resetPasswordButton.disabled=false;
  }
});

const verifyResetButton=document.getElementById("adminVerifyReset");
verifyResetButton.addEventListener("click",async()=>{
  if(!sb||!recoveryToken||verifyResetButton.disabled)return;
  verifyResetButton.disabled=true;
  authStatus.textContent="Checking the reset link…";
  try{
    const {data,error}=await sb.auth.verifyOtp({type:"recovery",token_hash:recoveryToken});
    if(error&&error.code!=="otp_expired"){
      authStatus.textContent=error.message;
      return;
    }

    recoveryToken=null;
    resetVerification.hidden=true;
    loginFields.hidden=false;
    if(!data?.session){
      authStatus.textContent=expiredLinkMessage;
      return;
    }
    settingPassword=true;
    await showAdminIfAuthorized(data.session);
  }catch{
    authStatus.textContent="Couldn't check the reset link. Please try again.";
  }finally{
    verifyResetButton.disabled=false;
  }
});

passwordSetup.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!sb||passwordSetup.hidden||!settingPassword)return;
  const password=document.getElementById("adminNewPassword").value;
  if(!password||password!==document.getElementById("adminConfirmPassword").value){
    passwordStatus.textContent="Enter the same password in both fields.";
    return;
  }

  const saveButton=document.getElementById("adminSavePassword");
  if(saveButton.disabled)return;
  saveButton.disabled=true;
  passwordStatus.textContent="Saving password…";
  try{
    const {error}=await sb.auth.updateUser({password});
    if(error){
      passwordStatus.textContent=error.message;
      return;
    }
    settingPassword=false;
    passwordSetup.reset();
    const {data}=await sb.auth.getSession();
    await showAdminIfAuthorized(data.session);
  }catch{
    passwordStatus.textContent="Couldn't save your password. Please try again.";
  }finally{
    saveButton.disabled=false;
  }
});

document.getElementById("adminSignOut").addEventListener("click",()=>sb?.auth.signOut());

async function showAdminIfAuthorized(session){
  const version=++authVersion;
  if(recoveryToken)return;
  if(!session){
    guestLoadVersion+=1;
    photoLoadVersion+=1;
    adminSeating.clear();
    releasePhotoDownloads();
    loginCard.hidden=false;
    passwordSetup.hidden=true;
    workspace.hidden=true;
    if(settingPassword){
      settingPassword=false;
      authStatus.textContent=expiredLinkMessage;
    }
    return;
  }
  const {data,error}=await sb.rpc("is_wedding_admin");
  if(version!==authVersion)return;
  if(error||data!==true){
    settingPassword=false;
    authStatus.textContent="This account is not authorized for the couple dashboard.";
    await sb.auth.signOut();
    return;
  }
  authStatus.textContent="";
  loginCard.hidden=true;
  passwordSetup.hidden=!settingPassword;
  if(settingPassword){
    workspace.hidden=true;
    return;
  }
  workspace.hidden=false;
  await Promise.all([loadGuests(),loadPhotos()]);
}

document.getElementById("addGuestBtn").addEventListener("click",async()=>{
  if(!sb){
    status.textContent="Supabase is not configured for this site.";
    return;
  }

  const name=document.getElementById("guestInput").value.trim();
  const reservation=document.getElementById("reservationInput").value.trim();
  const tableValue=tableInput.value.trim();
  const seatValue=seatInput.value.trim();
  const tableNumber=Number(tableValue);
  const seatNumber=Number(seatValue);

  if(!name){
    status.textContent="Enter the guest name.";
    return;
  }

  if((tableValue && !seatValue) || (!tableValue && seatValue)){
    status.textContent="Enter both a table and seat, or leave both blank.";
    return;
  }

  if(tableValue){
    const capacity=seatingCapacities[tableNumber-1];
    if(!Number.isInteger(tableNumber) || !capacity){
      status.textContent=`Choose a table from 1 to ${seatingCapacities.length}.`;
      return;
    }
    if(!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > capacity){
      status.textContent=`Table ${tableNumber} has seats 1 to ${capacity}.`;
      return;
    }
  }

  const token=crypto.randomUUID().replaceAll("-","");

  const {error}=await sb.from("guests").insert({
    name,
    invite_token:token,
    reservation_number: reservation || null,
    table_number: tableValue ? tableNumber : null,
    seat_number: seatValue ? seatNumber : null
  });

  status.textContent=error?error.message:"Guest created.";

  if(!error){
    document.getElementById("guestInput").value="";
    document.getElementById("reservationInput").value="";
    tableInput.value="";
    seatInput.value="";
    updateSeatLimit();
    await loadGuests();
  }
});

async function loadGuests(){
  if(!sb)return;
  const version=++guestLoadVersion;

  const {data,error}=await sb
    .from("guests")
    .select("id,name,invite_token,invitation_url,active,reservation_number,table_number,seat_number,rsvp_status,rsvp_note,rsvp_responded_at")
    .order("name");

  if(version!==guestLoadVersion)return;
  if(error){
    status.textContent=error.message;
    return;
  }

  adminSeating.update(data);
  const box=document.getElementById("guestList");
  box.innerHTML="";

  const accepted=data.filter(g=>g.rsvp_status==="accepted").length;
  const declined=data.filter(g=>g.rsvp_status==="declined").length;
  const pending=data.length-accepted-declined;
  status.textContent=`RSVP totals: ${accepted} accepted · ${declined} declined · ${pending} awaiting response`;

  data.forEach(g=>{
    const url=g.invitation_url;

    const row=document.createElement("div");
    row.style.cssText="padding:14px 0;border-top:1px solid rgba(0,0,0,.08);display:grid;gap:6px";
    row.innerHTML=`
      <strong>${escapeHtml(g.name)}</strong>
      <span class="admin-rsvp admin-rsvp-${escapeHtml(g.rsvp_status || "pending")}">${formatRsvpStatus(g.rsvp_status)}</span>
      ${g.rsvp_note ? `<em class="admin-rsvp-note">&ldquo;${escapeHtml(g.rsvp_note)}&rdquo;</em>` : ""}
      ${g.rsvp_responded_at ? `<small>Responded ${escapeHtml(new Date(g.rsvp_responded_at).toLocaleString())}</small>` : ""}
      <code style="word-break:break-all">${url}</code>
      <button class="btn secondary copy" data-url="${url}" style="width:max-content">Copy Invitation Link</button>`;

    box.appendChild(row);
  });

  document.querySelectorAll(".copy").forEach(b=>{
    b.onclick=async()=>{
      await navigator.clipboard.writeText(b.dataset.url);
      status.textContent="Invitation link copied.";
    };
  });
}

function formatRsvpStatus(value){
  if(value === "accepted") return "Joyfully accepted";
  if(value === "declined") return "Regretfully declined";
  return "Awaiting response";
}

async function loadPhotos(){
  if(!sb)return;
  const version=++photoLoadVersion;

  const {data,error}=await sb
    .from("guest_photos")
    .select("id,storage_path,created_at,filter_name,guests(name)")
    .order("created_at",{ascending:false});

  if(version!==photoLoadVersion)return;
  if(error){
    status.textContent=error.message;
    return;
  }

  const box=document.getElementById("allPhotos");

  if(!data.length){
    releasePhotoDownloads();
    box.innerHTML='<p class="empty">No guest photos yet.</p>';
    return;
  }

  const photos=document.createDocumentFragment();
  for(const p of data){
    const {data:u}=await sb.storage
      .from("wedding-photos")
      .createSignedUrl(p.storage_path,3600);
    if(version!==photoLoadVersion)return;

    const guestName=p.guests?.name||"Guest";
    const f=document.createElement("figure");
    f.innerHTML=`
      <img crossorigin="anonymous" alt="">
      <figcaption>
        <strong>${escapeHtml(guestName)}</strong><br>
        ${new Date(p.created_at).toLocaleString()}
        <br><button type="button" class="btn secondary photo-download">Prepare 54 × 86 mm PNG</button>
        <span class="photo-download-status" role="status"></span>
        <span class="photo-download-links" hidden>
          <a class="btn secondary photo-download" download>Save PNG</a>
          <a class="btn secondary photo-download" target="_blank" rel="noopener">Open PNG</a>
        </span>
      </figcaption>`;

    const preview=f.querySelector("img");
    if(u?.signedUrl){
      preview.addEventListener("error",()=>{
        preview.removeAttribute("crossorigin");
        preview.src=u.signedUrl;
      },{once:true});
      preview.src=u.signedUrl;
    }
    const button=f.querySelector("button");
    button.addEventListener("click",()=>preparePhotoDownload(p,guestName,button,f,preview));
    photos.appendChild(f);
  }
  releasePhotoDownloads();
  box.replaceChildren(photos);
}

function releasePhotoDownloads(){
  for(const url of photoDownloadUrls)URL.revokeObjectURL(url);
  photoDownloadUrls.clear();
}

async function preparePhotoDownload(photo,guestName,button,card,preview){
  const feedback=card.querySelector(".photo-download-status");
  const hadFocus=document.activeElement===button;
  button.disabled=true;
  feedback.textContent="Preparing PNG…";
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{
    const timeout=new Promise((_,reject)=>{
      controller.signal.addEventListener("abort",()=>reject(controller.signal.reason),{once:true});
    });
    const png=await Promise.race([preparePhotoPng(photo.storage_path,preview,controller.signal),timeout]);
    if(!button.isConnected||workspace.hidden)return;

    const url=URL.createObjectURL(png);
    photoDownloadUrls.add(url);
    const links=card.querySelector(".photo-download-links");
    const saveLink=links.querySelector("[download]");
    const fileName=guestName.replace(/[<>:"/\\|?*]/g,"-");
    saveLink.href=url;
    saveLink.download=`${fileName} - ${photo.id.slice(0,8)} - 54x86mm.png`;
    links.querySelector('[target="_blank"]').href=url;
    links.hidden=false;
    button.classList.add("hidden");
    if(hadFocus&&document.activeElement===document.body)saveLink.focus();
    feedback.textContent="PNG ready to save.";
  }catch{
    feedback.textContent=controller.signal.aborted
      ? "This photo took too long to load. Please try again."
      : "Could not prepare this photo. Please try again.";
  }finally{
    clearTimeout(timer);
    button.disabled=false;
  }
}

async function preparePhotoPng(storagePath,preview,signal){
  if(preview.crossOrigin==="anonymous"&&preview.complete&&preview.naturalWidth){
    return createPhotoPng(preview);
  }

  const {data,error}=await sb.storage.from("wedding-photos").download(storagePath,{},{signal});
  if(error||!data)throw new Error("Could not load the original photo.");

  const url=URL.createObjectURL(data);
  try{
    return await createPhotoPng(await loadPhotoImage(url));
  }finally{
    URL.revokeObjectURL(url);
  }
}

function loadPhotoImage(url){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error("Could not read the original photo."));
    image.src=url;
  });
}

async function createPhotoPng(image){
  const pixelsPerMillimeter=12;
  const canvas=document.createElement("canvas");
  canvas.width=54*pixelsPerMillimeter;
  canvas.height=86*pixelsPerMillimeter;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,canvas.width,canvas.height);

  const frameMargin=3*pixelsPerMillimeter;
  const footerHeight=17*pixelsPerMillimeter;
  const scale=Math.min(
    (canvas.width-2*frameMargin)/image.naturalWidth,
    (canvas.height-frameMargin-footerHeight)/image.naturalHeight
  );
  const width=image.naturalWidth*scale;
  const height=image.naturalHeight*scale;
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(image,(canvas.width-width)/2,frameMargin,width,height);

  ctx.font='italic 42px "Times New Roman", serif';
  ctx.fillStyle="#29302b";
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.fillText("#adecember2remember",canvas.width/2,canvas.height-footerHeight/2);

  const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
  if(!png)throw new Error("Could not encode the photo as a PNG.");
  return setPngPrintDensity(png,pixelsPerMillimeter*1000);
}

async function setPngPrintDensity(png,pixelsPerMeter){
  const physicalDimensions=0x70485973; // pHYs
  const imageData=0x49444154; // IDAT
  const chunk=new DataView(new ArrayBuffer(21));
  chunk.setUint32(0,9);
  chunk.setUint32(4,physicalDimensions);
  chunk.setUint32(8,pixelsPerMeter);
  chunk.setUint32(12,pixelsPerMeter);
  chunk.setUint8(16,1); // The density unit is meters.

  // PNG checksums cover the chunk type and data, excluding the length.
  let crc=0xffffffff;
  for(const byte of new Uint8Array(chunk.buffer,4,13)){
    crc^=byte;
    for(let bit=0;bit<8;bit+=1){
      crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
  }
  chunk.setUint32(17,~crc);

  const source=new DataView(await png.arrayBuffer());
  for(let offset=8;offset+12<=source.byteLength;){
    const next=offset+12+source.getUint32(offset);
    const type=source.getUint32(offset+4);
    if(type===physicalDimensions||type===imageData){
      const tail=type===physicalDimensions?next:offset;
      return new Blob([png.slice(0,offset),chunk.buffer,png.slice(tail)],{type:"image/png"});
    }
    offset=next;
  }
  throw new Error("The PNG is missing its image data.");
}

function escapeHtml(s){
  return s.replace(/[&<>"']/g,m=>({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#039;"
  }[m]));
}
