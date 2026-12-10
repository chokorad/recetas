let fbApp=null, fbDb=null, fbUser=null, FB_PW='';
let fbUnsubscribe=null, fbTimer, fbQueue=Promise.resolve(), fbChanges=0;
let fbConnected=false, fbPending=false, fbLast='', fbStatus='';
let aplicandoNube=false;

function mostrarEstadoNube(){
  const account=fbUser?.email||fbUser?.uid;
  $('fb-msg').textContent=[
    account?'Cuenta: '+account:'Sin cuenta conectada',
    fbLast?'Última operación: '+fbLast:'',
    fbPending?'Hay cambios de este dispositivo por subir.':'',
    fbStatus
  ].filter(Boolean).join(' · ');
  $('fb-pull').disabled=$('fb-push').disabled=$('fb-auto').disabled=!fbConnected;
  $('rx-ultima-nube').disabled=!fbConnected;
  $('doc-sync').textContent=fbConnected?(fbPending?'Cambios pendientes en la nube':$('fb-auto').checked?'Sincronización automática activa':'Sincronización manual'):'';
}
function errorNube(error){
  console.error(error);
  fbStatus=error.message||'No se pudo sincronizar.';
  mostrarEstadoNube();
}
function registraOperacion(texto){
  fbStatus=texto;
  fbLast=new Date().toLocaleString('es-MX');
  mostrarEstadoNube();
}
function guardaEstadoPendiente(){
  LS.set('receta_fb_pendiente',fbPending);
  mostrarEstadoNube();
}
function programaSubida(){
  clearTimeout(fbTimer);
  if(fbConnected&&$('fb-auto').checked)
    fbTimer=setTimeout(()=>{if(fbConnected&&$('fb-auto').checked)fbPush().catch(errorNube);},650);
}
function cloudPush(){
  if(aplicandoNube)return;
  fbChanges++;
  fbPending=true;
  guardaEstadoPendiente();
  programaSubida();
}

function loadScript(src){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;
    script.onload=resolve;
    script.onerror=reject;
    document.head.appendChild(script);
  });
}
async function loadFirebase(){
  const root='https://www.gstatic.com/firebasejs/10.12.2/firebase-';
  if(!window.firebase) await loadScript(root+'app-compat.js');
  if(!firebase.auth) await loadScript(root+'auth-compat.js');
  if(!firebase.firestore) await loadScript(root+'firestore-compat.js');
}
function fbInit(cfg){
  if(!fbApp){
    fbApp=firebase.initializeApp(JSON.parse(cfg));
    fbDb=firebase.firestore();
  }
}
function mergeByTs(base,updates){
  const merged={...base};
  for(const [key,value] of Object.entries(updates||{})){
    if(!Object.hasOwn(merged,key)||(value.ts||0)>(merged[key].ts||0)) merged[key]=value;
  }
  return merged;
}
function ctrlRecords(values, timestamps){
  return Object.fromEntries(Object.entries(values).map(([name,grupo])=>[name,{grupo,ts:timestamps[name]||0}]));
}
function ctrlColumns(records){
  const entries=Object.entries(records);
  return {
    values:Object.fromEntries(entries.map(([key,r])=>[key,r.grupo])),
    timestamps:Object.fromEntries(entries.map(([key,r])=>[key,r.ts]))
  };
}
async function descifraNube(value,password,fallback){
  if(!value) return fallback;
  try{return JSON.parse(await decSig(value,password));}
  catch{
    throw new Error('No se pudieron leer los datos cifrados. Comprueba que usas la misma contraseña que en tus otros dispositivos.');
  }
}
async function leeNube(data,password){
  const [pacientes,documentos,ultima]=await Promise.all([
    descifraNube(data.pacientes,password,{}),
    descifraNube(data.documentos,password,{}),
    descifraNube(data.ultimaReceta,password,null)
  ]);
  return {
    pacientes,documentos,ultima,
    meds:JSON.parse(data.meds||'{}'),
    ctrl:ctrlRecords(JSON.parse(data.ctrl||'{}'),JSON.parse(data.ctrlTs||'{}'))
  };
}
function aplicaNube(remote){
  aplicandoNube=true;
  try{
    dbSet('receta_pacientes',mergeByTs(remote.pacientes,pacientes()));
    dbSet('receta_meds',mergeByTs(remote.meds,medsCat()));
    const ctrl=ctrlColumns(mergeByTs(remote.ctrl,ctrlRecords(dbGet('receta_ctrl'),dbGet('receta_ctrl_ts'))));
    dbSet('receta_ctrl',ctrl.values);
    dbSet('receta_ctrl_ts',ctrl.timestamps);
    aplicaRegistros(remote.documentos);
    refreshPacCat();
    refreshMedCat();
    renderCtrlList();
    refreshDetectAll();
  }finally{aplicandoNube=false;}
}

function usaNube(operation){
  const account=fbUser?.uid, password=FB_PW;
  const activa=()=>Boolean(account&&fbUser?.uid===account&&FB_PW===password);
  const task=async()=>{
    if(!activa())throw new Error('Conéctate a Firebase en Opciones para sincronizar.');
    return operation(fbDb.collection('users').doc(account),password,activa);
  };
  fbQueue=fbQueue.catch(()=>{}).then(task);
  return fbQueue;
}
function fbPull(){
  return usaNube(async(ref,password,activa)=>{
    const snap=await ref.get({source:'server'});
    const remote=await leeNube(snap.data()||{},password);
    if(!activa())return;
    aplicaNube(remote);
    registraOperacion(snap.exists?'Datos traídos y combinados en este dispositivo.':'Todavía no hay información en la nube.');
  });
}
function fbPush(){
  return usaNube(async(ref,password,activa)=>{
    const changes=fbChanges;
    const merged=await fbDb.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      // Valida todos los campos cifrados existentes antes de preparar cualquier escritura.
      const remote=await leeNube(snap.data()||{},password);
      const all={
        pacientes:mergeByTs(remote.pacientes,pacientes()),
        meds:mergeByTs(remote.meds,medsCat()),
        ctrl:mergeByTs(remote.ctrl,ctrlRecords(dbGet('receta_ctrl'),dbGet('receta_ctrl_ts'))),
        documentos:mergeByTs(remote.documentos,datosDocumentos)
      };
      const local=ultimaReceta;
      const subidaUltima=local&&(!remote.ultima||(local.generada||0)>(remote.ultima.generada||0));
      const ctrl=ctrlColumns(all.ctrl);
      const [pac,docs,ultima]=await Promise.all([
        encSig(JSON.stringify(all.pacientes),password),
        encSig(JSON.stringify(all.documentos),password),
        subidaUltima?encSig(JSON.stringify(local),password):null
      ]);
      if(!activa())throw new Error('La cuenta cambió antes de completar la subida.');
      const update={pacientes:pac,documentos:docs,meds:JSON.stringify(all.meds),
        ctrl:JSON.stringify(ctrl.values),ctrlTs:JSON.stringify(ctrl.timestamps),ts:Date.now()};
      if(ultima)update.ultimaReceta=ultima;
      tx.set(ref,update,{merge:true});
      return all;
    });
    if(!activa())return;
    aplicaNube(merged);
    if(fbChanges===changes)fbPending=false;
    guardaEstadoPendiente();
    registraOperacion('Cambios combinados y subidos a la nube.');
  });
}
function fbTraer(){ fbPull().catch(errorNube); }
function fbSubir(){ fbPush().catch(errorNube); }

function fbListen(){
  fbUnsubscribe?.();
  fbUnsubscribe=null;
  if(!fbConnected||!$('fb-auto').checked)return;
  const uid=fbUser.uid;
  fbUnsubscribe=fbDb.collection('users').doc(uid).onSnapshot(snap=>{
    if(!snap.exists||snap.metadata.hasPendingWrites||snap.metadata.fromCache)return;
    usaNube(async(_ref,password,activa)=>{
      if(fbUser.uid!==uid||!$('fb-auto').checked)return;
      const remote=await leeNube(snap.data(),password);
      if(activa()&&$('fb-auto').checked){
        aplicaNube(remote);
        registraOperacion('Información de la nube recibida.');
      }
    }).catch(errorNube);
  },errorNube);
}
async function fbAutomatico(){
  LS.set('receta_fb_auto',$('fb-auto').checked);
  clearTimeout(fbTimer);
  fbListen();
  mostrarEstadoNube();
  if(fbConnected&&$('fb-auto').checked){
    try{await fbPull();if($('fb-auto').checked&&fbPending)await fbPush();}
    catch(error){errorNube(error);}
  }
}

async function fbSesion(user,password){
  fbUnsubscribe?.();
  fbUnsubscribe=null;
  fbUser=user;
  FB_PW=password;
  fbConnected=false;
  fbStatus='Verificando acceso a la nube…';
  mostrarEstadoNube();
  try{
    await fbPull();
    if(fbUser!==user||FB_PW!==password)return;
    fbConnected=true;
    mostrarEstadoNube();
    fbListen();
    if($('fb-auto').checked&&fbPending)await fbPush();
  }catch(error){errorNube(error);}
}
async function fbConnect(){
  const cfg=$('fb-config').value.trim(), password=$('fb-enc').value;
  if(!password){errorNube(new Error('Escribe la contraseña de cifrado.'));return;}
  try{
    JSON.parse(cfg);
    await loadFirebase();
    fbInit(cfg);
    const provider=new firebase.auth.GoogleAuthProvider();
    const current=firebase.auth().currentUser;
    let user=current;
    if(!user){
      try{user=(await firebase.auth().signInWithPopup(provider)).user;}
      catch(error){
        if(!['auth/popup-blocked','auth/operation-not-supported-in-this-environment'].includes(error.code))throw error;
        LS.set('receta_fb',{cfg});
        localStorage.setItem('receta_fb_enc',password);
        await firebase.auth().signInWithRedirect(provider);
        return;
      }
    }
    LS.set('receta_fb',{cfg});
    localStorage.setItem('receta_fb_enc',password);
    await fbSesion(user,password);
  }catch(error){errorNube(error);}
}
async function fbLogout(){
  try{if(window.firebase&&firebase.auth)await firebase.auth().signOut();}
  catch(error){errorNube(error);return;}
  fbUnsubscribe?.();
  fbUnsubscribe=null;
  clearTimeout(fbTimer);
  fbConnected=false;
  fbUser=null;
  FB_PW='';
  fbLast='';
  fbStatus='Sesión cerrada en este dispositivo.';
  localStorage.removeItem('receta_fb');
  localStorage.removeItem('receta_fb_enc');
  $('fb-enc').value='';
  mostrarEstadoNube();
}
async function fbAuto(){
  const saved=LS.get('receta_fb',null);
  const password=localStorage.getItem('receta_fb_enc')||'';
  fbPending=LS.get('receta_fb_pendiente',false);
  $('fb-auto').checked=LS.get('receta_fb_auto',false);
  mostrarEstadoNube();
  window.addEventListener('online',()=>{
    if(fbUser&&!fbConnected)fbSesion(fbUser,FB_PW);
    else if(fbPending)programaSubida();
  });
  if(!saved?.cfg||!password)return;
  $('fb-config').value=saved.cfg;
  $('fb-enc').value=password;
  try{
    await loadFirebase();
    fbInit(saved.cfg);
    const redirected=await firebase.auth().getRedirectResult();
    const user=redirected?.user||await new Promise(resolve=>{
      const stop=firebase.auth().onAuthStateChanged(user=>{stop();resolve(user);});
    });
    if(user)await fbSesion(user,password);
  }catch(error){errorNube(error);}
}

async function cargaUltimaNube(){
  const button=$('rx-ultima-nube');
  const status=$('rx-ultima-msg');
  button.disabled=true;
  status.textContent='Buscando la última receta en la nube…';
  try{
    const receta=await usaNube(async(ref,password,activa)=>{
      const snap=await ref.get({source:'server'});
      const value=await descifraNube(snap.data()?.ultimaReceta,password,null);
      return activa()?value:null;
    });
    if(!receta){status.textContent='Todavía no hay una última receta guardada en la nube.';return;}
    status.textContent=descripcionUltimaReceta(receta);
    if(modoDocumento==='receta')cargaUltimaReceta(receta);
  }catch(error){status.textContent=error.message||'No se pudo traer la última receta.';}
  finally{button.disabled=!fbConnected;}
}
