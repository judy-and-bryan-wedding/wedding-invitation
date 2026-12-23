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
let photoLoadVersion=0;

if(!ready){
  authStatus.textContent="Supabase is not configured for this site.";
}else{
  sb=supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
  sb.auth.getSession().then(({data})=>showAdminIfAuthorized(data.session));
  sb.auth.onAuthStateChange((_event,session)=>{
    setTimeout(()=>showAdminIfAuthorized(session),0);
  });
}

document.getElementById("adminSignIn").addEventListener("click",async()=>{
  if(!sb)return;
  authStatus.textContent="Signing in…";
  const {error}=await sb.auth.signInWithPassword({
    email:document.getElementById("adminEmail").value.trim(),
    password:document.getElementById("adminPassword").value
  });
  if(error)authStatus.textContent=error.message;
});

document.getElementById("adminSignOut").addEventListener("click",()=>sb?.auth.signOut());

async function showAdminIfAuthorized(session){
  if(!session){
    photoLoadVersion+=1;
    loginCard.hidden=false;
    workspace.hidden=true;
    return;
  }
  const {data,error}=await sb.rpc("is_wedding_admin");
  if(error||data!==true){
    authStatus.textContent="This account is not authorized for the couple dashboard.";
    await sb.auth.signOut();
    return;
  }
  authStatus.textContent="";
  loginCard.hidden=true;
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

  const {data,error}=await sb
    .from("guests")
    .select("id,name,invite_token,invitation_url,active,reservation_number,table_number,seat_number,rsvp_status,rsvp_note,rsvp_responded_at")
    .order("name");

  if(error){
    status.textContent=error.message;
    return;
  }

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
      <img src="${u?.signedUrl||""}" alt="">
      <figcaption>
        <strong>${escapeHtml(guestName)}</strong><br>
        ${new Date(p.created_at).toLocaleString()}
        <br><button type="button" class="btn secondary photo-download">Download 54 × 86 mm PDF</button>
        <span class="photo-download-status" role="status"></span>
      </figcaption>`;

    const button=f.querySelector(".photo-download");
    const feedback=f.querySelector(".photo-download-status");
    button.addEventListener("click",()=>downloadPhoto(p,guestName,button,feedback));
    photos.appendChild(f);
  }
  box.replaceChildren(photos);
}

async function downloadPhoto(photo,guestName,button,feedback){
  button.disabled=true;
  feedback.textContent="Preparing PDF…";
  try{
    const {data,error}=await sb.storage.from("wedding-photos").download(photo.storage_path);
    if(error)throw error;

    const pdfBytes=await createPhotoPdf(data);
    const url=URL.createObjectURL(new Blob([pdfBytes],{type:"application/pdf"}));
    const link=document.createElement("a");
    const fileName=guestName.replace(/[<>:"/\\|?*]/g,"-");
    link.href=url;
    link.download=`${fileName} - ${photo.id.slice(0,8)} - 54x86mm.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    feedback.textContent="";
  }catch{
    feedback.textContent="Could not download this photo. Please try again.";
  }finally{
    button.disabled=false;
  }
}

async function createPhotoPdf(photo){
  const {PDFDocument,PrintScaling,StandardFonts,rgb}=PDFLib;
  const pdf=await PDFDocument.create();
  const pointsPerMillimeter=72/25.4;
  const page=pdf.addPage([54*pointsPerMillimeter,86*pointsPerMillimeter]);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);

  let image;
  if(photo.type==="image/png"){
    image=await pdf.embedPng(await photo.arrayBuffer());
  }else{
    const bitmap=await createImageBitmap(photo);
    const canvas=document.createElement("canvas");
    canvas.width=bitmap.width;
    canvas.height=bitmap.height;
    canvas.getContext("2d").drawImage(bitmap,0,0);
    bitmap.close();
    image=await pdf.embedPng(canvas.toDataURL("image/png"));
  }

  const {width:pageWidth,height:pageHeight}=page.getSize();
  const frameMargin=3*pointsPerMillimeter;
  const footerHeight=17*pointsPerMillimeter;
  const {width,height}=image.scaleToFit(pageWidth-2*frameMargin,pageHeight-frameMargin-footerHeight);
  page.drawImage(image,{x:(pageWidth-width)/2,y:pageHeight-frameMargin-height,width,height});

  const hashtag="#adecember2remember";
  const font=await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const size=10;
  page.drawText(hashtag,{
    x:(pageWidth-font.widthOfTextAtSize(hashtag,size))/2,
    y:(footerHeight-font.heightAtSize(size))/2,
    font,
    size,
    color:rgb(0.16,0.19,0.17)
  });
  return pdf.save();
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
