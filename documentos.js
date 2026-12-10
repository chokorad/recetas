const tiposDocumento = {
  receta: 'Receta', certificado: 'Certificado médico', referencia: 'Hoja de referencia',
  recomendacion: 'Carta de recomendación', libre: 'Texto libre'
};
const textoCertificado = 'El médico que suscribe certifica que, habiendo realizado una valoración médica y exploración física a {{paciente}}, se encontró que, al momento de la valoración, se encuentra clínicamente sano y en condiciones de realizar las actividades habituales propias de su edad.\n\nSe expide el presente certificado a petición de la persona interesada para los fines que a su interés convengan.';
const cartas = {
  radiologia: 'Por medio de la presente, me permito recomendar ampliamente a {{persona}}.\n\nDurante el tiempo en que he tenido la oportunidad de conocer su labor médica, ha demostrado sólidos conocimientos en su especialidad, profesionalismo y un excelente trato hacia los pacientes y sus familiares.\n\nAsimismo, destaca por su precisión en la interpretación de estudios de imagen y su desempeño en procedimientos guiados por imagen. Por lo anterior, le recomiendo con plena confianza.\n\nSe extiende la presente para los fines que a la persona interesada convengan. Quedo a su disposición para cualquier aclaración.',
  general: 'Por medio de la presente, hago constar que conozco a {{persona}} desde hace {{tiempo}}, en el contexto de {{relacion}}.\n\nDurante ese tiempo he podido constatar que es una persona íntegra y responsable, que cumple con seriedad los compromisos que asume. Por lo anterior, me permito recomendarle ampliamente.\n\nSe extiende la presente para los fines que a la persona interesada convengan. Quedo a su disposición para cualquier aclaración.'
};
const nombreProfesional = 'Dr. Mario Humberto Quintero Peña';
let datosDocumentos = {};
let perfilActivo = 'principal';
let modoDocumento = 'receta';
let borrador = {};
let inicializadoDocumentos = false;
let exportandoDocumento = false;
let pendienteDocumentos;
let restaurandoBorrador = false;
let estadoMostrado;
const camposPaciente = ['nombre','fecha','fnac','edad','dom','dom-show','dx'];
const camposReceta = ['nota', ...camposPaciente];
const camposMedicamento = ['name','ind','ctrl','qty','pcs','unit','cont'];

function opciones(select, items, value){
  select.replaceChildren(...items.map(([id,label])=>new Option(label,id)));
  if(items.some(([id])=>id===value)) select.value=value;
}
function registros(prefijo){
  return Object.entries(datosDocumentos).filter(([key,value])=>key.startsWith(prefijo)&&!value.eliminado);
}
function escribeRegistro(key,value){
  datosDocumentos[key]={...value,ts:Math.max(Date.now(),(datosDocumentos[key]?.ts||0)+1)};
  // Los borradores clínicos se mantienen en memoria y se guardan cifrados en Firebase.
  LS.set('receta_documentos',Object.fromEntries(Object.entries(datosDocumentos).filter(([id])=>!id.startsWith('borrador:'))));
  clearTimeout(pendienteDocumentos);
  pendienteDocumentos=setTimeout(()=>sincronizaDocumentos().catch(errorDocumentos),550);
}
function errorDocumentos(error){
  console.error(error);
  $('doc-sync').textContent='No se sincronizaron los cambios. Revisa tu conexión y contraseña de cifrado en Opciones.';
}
function actualizaPerfiles(){
  const lista=registros('perfil:').map(([id,p])=>[id.slice(7),p.etiqueta]);
  if(!lista.some(([id])=>id===perfilActivo)) perfilActivo=lista[0][0];
  opciones($('perfil-activo'),lista,perfilActivo);
  opciones($('s-perfil'),lista,$('s-perfil').value||perfilActivo);
  const p=datosDocumentos['perfil:'+perfilActivo];
  S={...DEFAULTS,...p};
  $('doc-perfil-info').textContent=[S.titulo,S.linea1,S.direccion].filter(Boolean).join(' · ');
  applySettings();
}
function cambiaPerfil(id){
  perfilActivo=id;
  LS.set('receta_perfil_activo',id);
  actualizaPerfiles();
  sync();
}
function cargaPerfil(id){
  const p=datosDocumentos['perfil:'+id];
  if(!p) return;
  for(const [input,key] of Object.entries({'s-etiqueta':'etiqueta','s-nombre':'nombre','s-ciudad':'ciudad','s-tit':'titulo','s-l1':'linea1','s-l2':'linea2','s-l3':'linea3','s-dir':'direccion','s-tel':'telefono','s-tamano':'tamano'})){
    $(input).value=p[key]||'';
  }
  $('s-linea').checked=p.mostrarLinea!==false;
}
function nuevoPerfil(){
  opciones($('s-perfil'),[...registros('perfil:').map(([id,p])=>[id.slice(7),p.etiqueta]),['nuevo','Nuevo perfil']],'nuevo');
  $('s-etiqueta').value='';
  for(const id of ['s-tit','s-l1','s-l2','s-l3','s-dir','s-tel']) $(id).value='';
  $('s-etiqueta').focus();
}
function guardaPerfil(config){
  const etiqueta=$('s-etiqueta').value.trim(), nombre=$('s-nombre').value.trim();
  if(!etiqueta||!nombre){alert('Escribe el nombre del perfil y el nombre profesional.');return false;}
  const id=$('s-perfil').value==='nuevo'?crypto.randomUUID():$('s-perfil').value;
  escribeRegistro('perfil:'+id,{...config,etiqueta,nombre,ciudad:$('s-ciudad').value.trim()});
  cambiaPerfil(id);
  return true;
}
function eliminaPerfil(){
  const id=$('s-perfil').value;
  if(id==='principal'||id==='nuevo') return;
  if(!confirm('¿Eliminar este perfil profesional?')) return;
  escribeRegistro('perfil:'+id,{eliminado:true});
  actualizaPerfiles();
  cargaPerfil($('s-perfil').value);
  sync();
}

function campos(ids){
  return Object.fromEntries(ids.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
}
function restauraCampos(values){
  for(const [id,value] of Object.entries(values||{})){
    const input=$(id);
    if(!input) continue;
    if(input.type==='checkbox') input.checked=Boolean(value);
    else input.value=value;
  }
}
function estadoBorrador(){
  if(modoDocumento==='receta'){
    const meds=[...$('meds').children].map(row=>camposMedicamento.map(key=>{
      const input=row.querySelector('.m-'+key);
      return input.type==='checkbox'?input.checked:input.value;
    }));
    return {campos:campos(camposReceta),meds};
  }
  return {...borrador,campos:campos(camposPaciente)};
}
function guardaBorrador(){
  if(!inicializadoDocumentos||restaurandoBorrador||exportandoDocumento) return;
  const state=estadoBorrador();
  const serial=JSON.stringify(state);
  if(serial===estadoMostrado) return;
  estadoMostrado=serial;
  escribeRegistro('borrador:'+modoDocumento,state);
}
function borradorInicial(tipo){
  return {
    titulo:tipo==='libre'?'':tiposDocumento[tipo],
    cuerpo:tipo==='certificado'?textoCertificado:tipo==='recomendacion'?cartas.radiologia:'',
    carta:'radiologia', destinatario:['certificado','recomendacion'].includes(tipo)?'A quien corresponda:':'',
    persona:'', tiempo:'', relacion:'', motivo:'', hallazgos:'', conducta:''
  };
}
function muestraBorrador(){
  const tipo=modoDocumento;
  for(const input of $('doc-editor').querySelectorAll('[data-campo]')) input.value=borrador[input.dataset.campo]||'';
  for(const panel of $('doc-editor').querySelectorAll('[data-tipos]')) panel.hidden=!panel.dataset.tipos.split(' ').includes(tipo);
  $('doc-tiempo-panel').hidden=tipo!=='recomendacion'||borrador.carta!=='general';
  $('doc-relacion-panel').hidden=$('doc-tiempo-panel').hidden;
  $('doc-restaurar').hidden=!['certificado','recomendacion'].includes(tipo);
  $('doc-editor-titulo').textContent=tiposDocumento[tipo];
  $('doc-nuevo').textContent=tipo==='certificado'?'Nuevo certificado':'Nuevo documento';
  muestraPlantillas();
}
function cargaBorrador(tipo, nuevo=false){
  restaurandoBorrador=true;
  try{
    const saved=nuevo?null:datosDocumentos['borrador:'+tipo];
    if(nuevo) restauraCampos({nombre:'',fecha:todayLocal(),fnac:'',edad:'',dom:'','dom-show':false,dx:''});
    else if(saved) restauraCampos(saved.campos);
    borrador=borradorInicial(tipo);
    if(tipo==='receta'){
      if(saved||nuevo){
        $('nota').value=saved?.campos?.nota||'';
        $('meds').replaceChildren();
        for(const med of saved?.meds||[]) addMed(...med);
        if(!$('meds').children.length) addMed();
      }
    }else{
      const {campos,ts,...texto}=saved||{};
      Object.assign(borrador,texto);
      muestraBorrador();
    }
  }finally{ restaurandoBorrador=false; }
  estadoMostrado=nuevo?null:JSON.stringify(estadoBorrador());
}
function cambiaDocumento(tipo){
  guardaBorrador();
  modoDocumento=tipo;
  $('tipo-documento').value=tipo;
  const esReceta=tipo==='receta', esCarta=tipo==='recomendacion';
  const esPaciente=!esCarta&&tipo!=='libre';
  $('rx-editor').hidden=!esReceta;
  $('rx-ejemplo').hidden=!esReceta;
  $('rx-limpiar').hidden=!esReceta;
  $('doc-editor').hidden=esReceta;
  $('nombre').closest('.field').hidden=!esPaciente;
  $('fnac').closest('.field').hidden=!esReceta;
  $('edad').closest('.field').hidden=!esReceta;
  $('dom').closest('.field').hidden=!esReceta;
  $('dx').closest('.field').hidden=!esReceta;
  $('paciente-titulo').textContent=esPaciente?'Datos del paciente':'Fecha del documento';
  $('nombre').closest('.field').querySelector('.hint').hidden=!esReceta;
  $('receta').classList.toggle('documento',!esReceta);
  document.querySelector('header h1').textContent=esReceta?'Receta médica':tiposDocumento[tipo];
  $('r-pac').hidden=!esReceta;
  $('receta').classList.remove('documento-pagina','documento-cont');
  $('r-trat').textContent='Tratamiento:';
  $('p-body').style.fontSize='';
  $('recinfo').style.display='none';
  cargaBorrador(tipo);
  sync();
}
function muestraPlantillas(){
  const items=registros('plantilla:').filter(([,p])=>p.tipo===modoDocumento).map(([id,p])=>[id,p.nombre]);
  opciones($('doc-plantilla'),[['','Plantillas guardadas'],...items],$('doc-plantilla').value);
}
function guardaPlantilla(){
  const selected=$('doc-plantilla').value;
  const existente=datosDocumentos[selected];
  const nombre=prompt('Nombre de la plantilla',existente?.nombre||borrador.titulo)?.trim();
  if(!nombre) return;
  const {persona,tiempo,relacion,...contenido}=borrador;
  if($('nombre').value.trim()||persona.trim()){
    if(!confirm('Verifica que el texto de la plantilla no contenga datos personales. ¿Guardar?'))return;
  }
  const fondo=templates[curTpl]?.name;
  const key=existente?.nombre===nombre&&confirm('¿Actualizar la plantilla seleccionada?')?selected:'plantilla:'+crypto.randomUUID();
  escribeRegistro(key,{nombre,tipo:modoDocumento,contenido,fondo});
  muestraPlantillas();
  $('doc-plantilla').value=key;
}
function aplicaPlantilla(id){
  const p=datosDocumentos[id];
  if(!p) return;
  const fondo=templates.findIndex(t=>t.name===p.fondo);
  if(fondo>=0){$('tplSel').value=fondo;setTemplate(fondo);}
  borrador={...borrador,...p.contenido};
  muestraBorrador();
  sync();
}
function borraPlantilla(){
  const id=$('doc-plantilla').value;
  if(!id||!confirm('¿Eliminar la plantilla seleccionada?'))return;
  escribeRegistro(id,{eliminado:true});
  muestraPlantillas();
}

function textoDocumento(){
  const partes=[];
  const paciente=$('nombre').value.trim();
  if(borrador.destinatario.trim()) partes.push(borrador.destinatario.trim());
  if(modoDocumento==='referencia'){
    if(paciente) partes.push('Paciente: '+paciente);
    for(const [key,label] of [['motivo','Motivo del envío'],['hallazgos','Hallazgos relevantes'],['conducta','Conducta solicitada']]){
      if(borrador[key].trim()) partes.push(label+'\n'+borrador[key].trim());
    }
  }else{
    const values={paciente,persona:borrador.persona,tiempo:borrador.tiempo,relacion:borrador.relacion};
    const cuerpo=borrador.cuerpo.replace(/\{\{(\w+)\}\}/g,(marker,key)=>values[key]?.trim()||marker);
    if(cuerpo.trim()) partes.push(cuerpo.trim());
  }
  if(['certificado','recomendacion'].includes(modoDocumento)) partes.push('Atentamente,');
  return partes.join('\n\n');
}
function syncDocumento(){
  if(exportandoDocumento) return;
  $('r-trat').textContent=borrador.titulo||tiposDocumento[modoDocumento];
  const iso=$('fecha').value;
  const fecha=iso?new Date(iso+'T12:00:00').toLocaleDateString('es-MX',{day:'numeric',month:'long',year:'numeric'}):'';
  $('p-fechas').textContent=[S.ciudad,fecha].filter(Boolean).join(', a ');
  $('p-body').textContent=textoDocumento();
}
function validaDocumento(){
  if(!$('fecha').value){alert('Selecciona la fecha del documento.');return false;}
  if(['certificado','referencia'].includes(modoDocumento)&&!$('nombre').value.trim()){alert('Escribe el nombre del paciente.');$('nombre').focus();return false;}
  if(modoDocumento==='recomendacion'&&!borrador.persona.trim()){alert('Escribe el nombre de la persona recomendada.');$('doc-persona').focus();return false;}
  if(modoDocumento==='referencia'&&!borrador.motivo.trim()){alert('Escribe el motivo del envío.');$('doc-motivo').focus();return false;}
  if(modoDocumento!=='referencia'&&!borrador.cuerpo.trim()){alert('Escribe el texto del documento.');return false;}
  if(/\{\{\w+\}\}/.test(textoDocumento())){alert('Completa los campos pendientes del texto antes de exportar.');return false;}
  return true;
}
function paginaTexto(text,box){
  // Mide con el tamaño y el ancho reales de impresión. Conserva palabras y párrafos.
  const tokens=text.match(/\S+|\s+/gu)||[];
  const pages=[];
  let start=0;
  while(start<tokens.length){
    let low=start+1, high=tokens.length, end=start;
    while(low<=high){
      const middle=Math.floor((low+high)/2);
      box.textContent=tokens.slice(start,middle).join('').trim();
      if(box.scrollHeight<=box.clientHeight){end=middle;low=middle+1;}
      else high=middle-1;
    }
    if(end===start){
      const chars=Array.from(tokens[start]);
      let left=1,right=chars.length-1,fit=0;
      while(left<=right){
        const middle=Math.floor((left+right)/2);
        box.textContent=chars.slice(0,middle).join('');
        if(box.scrollHeight<=box.clientHeight){fit=middle;left=middle+1;}else right=middle-1;
      }
      if(!fit) throw new Error('Área de impresión demasiado pequeña');
      pages.push(chars.slice(0,fit).join(''));
      tokens[start]=chars.slice(fit).join('');
      continue;
    }
    pages.push(tokens.slice(start,end).join('').trim());
    start=end;
  }
  return pages;
}
async function exportaDocumento(accion){
  if(exportandoDocumento||!validaDocumento()) return;
  guardaBorrador();
  const print=accion==='print'?window.open('','_blank'):null;
  if(accion==='print'&&!print){alert('Permite ventanas emergentes para imprimir.');return;}
  const paper=$('receta'), box=$('p-body');
  const titulo=borrador.titulo||tiposDocumento[modoDocumento];
  const nombre=borrador.persona||(['certificado','referencia'].includes(modoDocumento)?$('nombre').value:'');
  const filename=[titulo,nombre].filter(Boolean).join('_').replace(/[^\p{L}\p{N}_ -]/gu,'').replace(/\s+/g,'_')+'.pdf';
  const carta=S.tamano==='carta', height=carta?11:6.071;
  exportandoDocumento=true;
  $('spinTxt').textContent='Preparando documento…';
  $('spin').style.display='flex';
  try{
    await document.fonts.ready;
    paper.classList.add('documento-pagina');
    const pages=paginaTexto(textoDocumento(),box), images=[];
    for(const [i,page] of pages.entries()){
      box.textContent=page;
      $('r-trat').textContent=pages.length>1?titulo+' · '+(i+1)+'/'+pages.length:titulo;
      paper.classList.toggle('documento-cont',i<pages.length-1);
      images.push(await render());
    }
    if(print){
      print.document.write('<!doctype html><html><head><title>'+esc(titulo)+'</title><style>@page{size:letter;margin:0}body{margin:0}img{width:8.5in;display:block;break-inside:avoid}img+img{break-before:page}</style></head><body>'+
        images.map(img=>'<img src="'+img+'" alt="">').join('')+'</body></html>');
      print.document.close();
      await Promise.all(Array.from(print.document.images,img=>img.decode()));
      print.print();
    }else{
      const pdf=new window.jspdf.jsPDF({orientation:'portrait',unit:'in',format:'letter'});
      images.forEach((img,i)=>{if(i)pdf.addPage();pdf.addImage(img,'JPEG',0,carta?0:0.35,8.5,height);});
      const file=new File([pdf.output('blob')],filename,{type:'application/pdf'});
      if(accion==='share'&&navigator.canShare?.({files:[file]})) await navigator.share({files:[file],title:titulo});
      else pdf.save(filename);
    }
  }catch(e){
    if(print) print.close();
    if(e.name!=='AbortError'){console.error(e);alert('No se pudo exportar el documento.');}
  }finally{
    paper.classList.remove('documento-pagina','documento-cont');
    exportandoDocumento=false;
    $('spin').style.display='none';
    syncDocumento();
  }
}

let sincronizacionDocumentos=Promise.resolve();
function aplicaRegistros(remotos){
  const key='borrador:'+modoDocumento;
  const antes=datosDocumentos[key]?.ts;
  datosDocumentos=mergeByTs(remotos,datosDocumentos);
  LS.set('receta_documentos',Object.fromEntries(Object.entries(datosDocumentos).filter(([id])=>!id.startsWith('borrador:'))));
  if(!$('modal').classList.contains('open')&&!exportandoDocumento&&!generandoReceta){
    actualizaPerfiles();
    syncFondo();
  }
  const editando=document.activeElement?.matches('input,textarea,select');
  if(antes!==datosDocumentos[key]?.ts&&!editando&&!exportandoDocumento&&!generandoReceta){
    cargaBorrador(modoDocumento);
    if(modoDocumento==='receta') sync();
    else syncDocumento();
  }
  if(document.activeElement!==$('doc-plantilla')) muestraPlantillas();
  if(document.activeElement!==$('rx-frecuente')) muestraRecetasFrecuentes();
}
function syncFondo(){
  const fondo=templates.findIndex(t=>t.name===datosDocumentos['fondo:actual']?.nombre);
  if(fondo>=0&&curTpl!==fondo){curTpl=fondo; $('tplSel').value=fondo; applyTemplate(fondo);}
}
async function leeRegistros(enc,password){
  return enc?JSON.parse(await decSig(enc,password)):{};
}
function sincronizaDocumentos(){
  if(!fbUser||!fbDb||!FB_PW) return Promise.resolve();
  const password=FB_PW, uid=fbUser.uid, db=fbDb;
  const ref=db.collection('users').doc(uid);
  const actualiza=async()=>{
    if(fbUser?.uid!==uid||FB_PW!==password) return;
    const merged=await db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      const remote=await leeRegistros(snap.data()?.documentos,password);
      const all=mergeByTs(remote,datosDocumentos);
      if(Object.keys(all).some(key=>all[key]!==remote[key]&&(all[key].ts!==(remote[key]?.ts)))){
        tx.set(ref,{documentos:await encSig(JSON.stringify(all),password)},{merge:true});
      }
      return all;
    });
    if(fbUser?.uid!==uid||FB_PW!==password)return;
    aplicaRegistros(merged);
    $('doc-sync').textContent='Perfiles, plantillas y borradores sincronizados.';
  };
  sincronizacionDocumentos=sincronizacionDocumentos.catch(()=>{}).then(actualiza);
  return sincronizacionDocumentos;
}
async function recibeDocumentos(enc){
  if(!enc||!FB_PW)return;
  try{aplicaRegistros(await leeRegistros(enc,FB_PW));}
  catch(error){errorDocumentos(error);}
}

function iniciaDocumentos(){
  datosDocumentos=LS.get('receta_documentos',{});
  if(!datosDocumentos['perfil:principal']){
    datosDocumentos['perfil:principal']={...S,tamano:'carta',etiqueta:'Perfil 1 · Médico general',nombre:nombreProfesional,ciudad:'Mexicali, Baja California',ts:0};
  }
  perfilActivo=LS.get('receta_perfil_activo','principal');
  opciones($('tipo-documento'),Object.entries(tiposDocumento),'receta');
  actualizaPerfiles();
  syncFondo();
  $('perfil-activo').addEventListener('change',e=>cambiaPerfil(e.target.value));
  $('tipo-documento').addEventListener('change',e=>cambiaDocumento(e.target.value));
  $('s-perfil').addEventListener('change',e=>cargaPerfil(e.target.value));
  $('doc-editor').addEventListener('input',e=>{
    const key=e.target.dataset.campo;
    if(!key)return;
    borrador[key]=e.target.value;
    if(key==='carta'){
      borrador.cuerpo=cartas[borrador.carta];
      muestraBorrador();
    }
    sync();
  });
  cambiaDocumento('receta');
  inicializadoDocumentos=true;
  ultimaReceta=LS.get(claveUltimaReceta,null);
  $('rx-ultima').disabled=!ultimaReceta;
  muestraRecetasFrecuentes();
}

function restauraTextoOriginal(){
  borrador.cuerpo=modoDocumento==='certificado'?textoCertificado:cartas[borrador.carta];
  muestraBorrador();
  sync();
}

const claveUltimaReceta='receta_ultima_generada';
let ultimaReceta;
function guardaUltimaReceta(estado){
  // Conserva una sola receta completa en el dispositivo para poder recuperarla sin conexión.
  ultimaReceta=estado;
  LS.set(claveUltimaReceta,estado);
  $('rx-ultima').disabled=false;
}
function cargaUltimaReceta(){
  if(!ultimaReceta)return;
  if(tieneContenidoReceta()&&!confirm('¿Reemplazar la receta que estás editando por la última generada?'))return;
  if(datosDocumentos['perfil:'+ultimaReceta.perfil]&&!datosDocumentos['perfil:'+ultimaReceta.perfil].eliminado){
    cambiaPerfil(ultimaReceta.perfil);
  }
  const fondo=templates.findIndex(t=>t.name===ultimaReceta.fondo);
  if(fondo>=0){$('tplSel').value=fondo;setTemplate(fondo);}
  cargaEstadoReceta(ultimaReceta);
  muestraRecetasFrecuentes('');
}
function tieneContenidoReceta(){
  const estado=estadoBorrador();
  return Boolean(estado.campos.nombre.trim()||estado.campos.nota.trim()||estado.meds.some(([nombre,indicacion])=>nombre.trim()||indicacion.trim()));
}
function cargaEstadoReceta(estado){
  const previo=restaurandoBorrador;
  restaurandoBorrador=true;
  try{
    restauraCampos(estado.campos);
    $('meds').replaceChildren();
    for(const med of estado.meds){
      addMed(...med);
      $('meds').lastElementChild.querySelector('.m-ctrl').checked=med[2];
    }
    if(!$('meds').children.length)addMed();
  }finally{restaurandoBorrador=previo;}
  sync();
}
function muestraRecetasFrecuentes(seleccion=$('rx-frecuente').value){
  const items=registros('frecuente:').map(([id,p])=>[id,p.nombre]);
  opciones($('rx-frecuente'),[['','Recetas frecuentes'],...items],seleccion);
  const activa=Boolean($('rx-frecuente').value);
  $('rx-actualiza').disabled=$('rx-elimina').disabled=!activa;
}
function guardaRecetaFrecuente(actualizar){
  const id=$('rx-frecuente').value;
  if(actualizar&&!id)return;
  const estado=estadoBorrador();
  const meds=estado.meds.filter(([nombre,indicacion])=>nombre.trim()||indicacion.trim());
  const nota=estado.campos.nota.trim();
  if(!meds.length&&!nota){alert('Agrega un tratamiento o una indicación para guardar la receta frecuente.');return;}
  const nombre=actualizar?datosDocumentos[id].nombre:prompt('Nombre de la receta frecuente')?.trim();
  if(!nombre)return;
  if(!confirm(actualizar?'¿Actualizar esta receta frecuente con el tratamiento editable?':'Verifica que el tratamiento y las indicaciones no incluyan datos del paciente. ¿Guardar receta frecuente?'))return;
  const key=actualizar?id:'frecuente:'+crypto.randomUUID();
  escribeRegistro(key,{nombre,meds,nota});
  muestraRecetasFrecuentes(key);
}
function cargaRecetaFrecuente(id){
  muestraRecetasFrecuentes(id);
  const receta=datosDocumentos[id];
  if(!receta||receta.eliminado)return;
  if(tieneContenidoReceta()&&!confirm('¿Reemplazar el contenido actual y comenzar una receta con esta plantilla?')){
    muestraRecetasFrecuentes('');
    return;
  }
  cargaEstadoReceta({
    campos:{nombre:'',fecha:todayLocal(),fnac:'',edad:'',dom:'','dom-show':false,dx:'',nota:receta.nota},
    meds:receta.meds
  });
}
function eliminaRecetaFrecuente(){
  const id=$('rx-frecuente').value;
  if(!id||!confirm('¿Eliminar la receta frecuente seleccionada?'))return;
  escribeRegistro(id,{eliminado:true});
  muestraRecetasFrecuentes('');
}
