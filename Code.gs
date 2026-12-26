/**
 * RECEPTOR CENTRAL de evaluaciones de campo (versión 12: cartillas por capas, recepción de envíos, caché de configuración).
 * Se pega en Google Sheets: Extensiones > Apps Script.
 *
 * Hojas que maneja (se crean solas):
 *   - "Usuarios":   DNI, nombre, rol, usuario, clave cifrada, estatus y accesos (sub fundos y plantillas)
 *   - "Maestra":    programa de producción (sede, cultivo, sub fundo, fundo, módulo, lote, turno, válvula...)
 *   - "Umbrales":   maestra de umbrales (cultivo, grupo, variable, ítem, umbral, órgano, semana de cultivo, campaña)
 *   - "Plantillas": formularios de evaluación definidos por el administrador (cada uno pertenece a un módulo)
 *   - "Fundos" (sede, fundo, sub fundo, centro de costo) y "Variedades": catálogos del módulo Agrícola
 *   - "Placas" y "Áreas": catálogos del módulo Soporte
 *   - "Reservas_Combustible": reservas de combustible enviadas desde los celulares
 *   - Una hoja por cartilla de evaluación, llamada "<Módulo> - <nombre de la cartilla>" (se crea sola con el primer registro).
 *     Si cambias el nombre de la cartilla en la app, su hoja cambia de nombre sola: no renombres estas hojas a mano.
 *
 * Roles: "admin" (todos los permisos) y "evaluador" (solo los sub fundos y plantillas que se le asignen).
 * IMPORTANTE: administra Usuarios, Maestra, Umbrales y Plantillas desde la app, no editando las hojas a mano.
 *
 * Si vienes de la versión 4, las hojas Usuarios y Maestra se convierten solas al nuevo formato
 * la primera vez que se usa esta versión (queda una copia de respaldo de cada una).
 */

const HOJA_VIEJA = "Registros";   // hasta la versión 5 todo iba aquí; pasa a ser la hoja de Fitosanidad
const HOJA_USR  = "Usuarios";
const HOJA_MAE  = "Maestra";
const HOJA_PLA  = "Plantillas";
const HOJA_UMB  = "Umbrales";
const HOJA_ARE  = "Áreas";
const HOJA_FUN  = "Fundos";
const HOJA_VAR  = "Variedades";
const HOJA_PLC  = "Placas";

// Módulo Soporte: la "Reserva de combustible" es una carilla fija del sistema (no se edita en Plantillas).
// El administrador la asigna a los usuarios igual que cualquier plantilla.
const COMB_ID = "combustible";
const COMB_BASE = ["id","fecha_registro","hora","usuario","registrado_por","placa","conductor","tipo_unidad","sub_fundo","area","centro_costo",
                   "tipo_combustible","cod_sap","km","fecha_abastecimiento","galones","observaciones","alerta_permiso","enviado_por","recibido",
                   "latitud","longitud","precision_m","estado_registro","corrige_a","anulado_por","anulado_en","motivo_anulacion"];
const COMB_TEXTO = ["placa","conductor","tipo_unidad","sub_fundo","area","centro_costo","tipo_combustible","cod_sap"];   // siempre como texto (ceros a la izquierda)
const ACU_ID = "acuerdos", ACU_SEG = "acuerdos_seg", ACU_GER = "acuerdos_ger";
const PLA_ACUERDOS = [
  { id: ACU_ID,  nombre: "Acuerdos · Registrar", version: 1, activa: true, campos: [], mod_eval: "soporte", fija: true },
  { id: ACU_SEG, nombre: "Acuerdos · Seguimiento (estado, conclusión y sustento)", version: 1, activa: true, campos: [], mod_eval: "soporte", fija: true },
  { id: ACU_GER, nombre: "Acuerdos · Gerencia agrícola (observación)", version: 1, activa: true, campos: [], mod_eval: "soporte", fija: true }
];
const PTTO_ID = "ptto_mo";
const PLA_PTTO = [{ id: PTTO_ID, nombre: "Presupuesto de mano de obra · Ver", version: 1, activa: true, campos: [], mod_eval: "soporte", fija: true }];
const PLA_COMBUSTIBLE = { id: COMB_ID, nombre: "Reserva de combustible", version: 1, activa: true, campos: [], mod_eval: "soporte", fija: true };

// Módulos de evaluación (el módulo "Agrícola" es de administración y no recibe registros)
const MODULOS = [
  { id: "fitosanidad", nombre: "Fitosanidad", hoja: "Registros_Fitosanidad" },
  { id: "riego",       nombre: "Riego",       hoja: "Registros_Riego" },
  { id: "fenologia",   nombre: "Fenología",   hoja: "Registros_Fenología" },
  { id: "calidad",     nombre: "Calidad",     hoja: "Registros_Calidad" },
  { id: "soporte",     nombre: "Soporte",     hoja: "Reservas_Combustible", base: COMB_BASE, texto: ["A:C", "F:M", "O:O"], fija: true }
];
function modulo_(id) {
  const n = normTxt_(id);
  for (let i = 0; i < MODULOS.length; i++) if (normTxt_(MODULOS[i].id) === n || normTxt_(MODULOS[i].nombre) === n) return MODULOS[i];
  return null;
}

// Catálogos del módulo Agrícola
const FUN_HEAD = ["Sede","Fundo","Sub_Fundo","Centro de costo","Estado","id"];
const ARE_HEAD = ["Área","Estado","id"];
const VAR_HEAD = ["Cultivo","Variedad","Estado","id"];
const PLC_HEAD = ["Placa","Chofer","Tipo de unidad","Tipo de combustible","Cód. SAP combustible","Sub Fundo","Área","Centro de costo","Capacidad máx. (gal)","Estado","id"];
const COMBUSTIBLES = ["Gasolina regular", "Gasolina 95", "Petróleo diesel 2"];


// Columnas fijas de Registros. Los campos de la plantilla se agregan solos a la derecha.
const BASE = ["id","fecha","hora","usuario","evaluador","plantilla","version_plantilla","campana",
              "sede","cultivo","fundo","sub_fundo","modulo","lote","turno","valvula","sector","pep","variedad","etapa",
              "planta","dias_desde_inicio_campana","semana_cultivo","latitud","longitud","precision_m","total_conteos",
              "observaciones","codigo_muestra","duracion_s","area_ha","n_fotos","alerta_campana","alerta_permiso","enviado_por","recibido",
              "estado_registro","corrige_a","anulado_por","anulado_en","motivo_anulacion"];
const RESERVADAS = BASE.concat(["maestra_id","plantilla_id"]);

// Usuarios: DNI, nombre completo, rol, usuario abreviado, clave (salt+hash), estatus, accesos
const USR_COLS = ["DNI","Nombre completo","Rol","Usuario","salt","hash","Estatus","Sub fundos","Plantillas","Creado"];
const ESTATUS  = ["ACTIVO","CERRADO"];

// Maestra (programa de producción): este es el orden de las columnas; "id" va al final (uso interno de la app)
const MAE_HEAD = ["Sede","Cultivo","Fundo","Sub_Fundo","Módulo","Lote","Turno","Válvula","Área","Plantas","Densidad",
                  "Variedad","Etapa","Inicio de campaña","Inicio de cosecha","Cierre de campaña","Campaña","PEP",
                  "Estado Campaña","id"];
const MAE_KEYS = ["sede","cultivo","fundo","sub_fundo","modulo","lote","turno","valvula","area","plantas","densidad",
                  "variedad","etapa","inicio_campana","inicio_cosecha","cierre_campana","campana","pep",
                  "estado","id"];
const SEDES   = ["CARAZ","ICA","NEPEÑA","NAZCA","CASCAS"];
const ETAPAS  = ["M","I"];
const ESTADOS = ["ACTIVO","CERRADO"];

// Umbrales
const UMB_HEAD = ["Cultivo","Grupo","Variable","Ítem","Umbral","Órgano evaluado","Semana de cultivo","Campaña","id"];
const GRUPOS   = ["Benéficos","Plagas","Enfermedades"];
const ORGANOS  = ["Brote","Planta","Flores","Baya","Cobertura"];

// Plantillas
let _VAR = null;   // variedades leídas en esta ejecución
const PLA_COLS = ["id","nombre","version","activa","campos","actualizado","Módulo de evaluación","Configuración"];
const PLA_COL_MOD = 7, PLA_COL_CFG = 8;      // la columna de configuración (encabezado, capas…) se agregó en la versión 12
const TIPOS = ["conteo","entero","decimal","texto","lista","si_no","fecha","calculado"];
const OPS_FORMULA = ["suma","resta","producto","division","porcentaje","promedio","presencia"];
const HOJA_REC = "Recepcion";

const DIAS_TOKEN  = 30;     // la sesión se renueva sola cada vez que el celular envía datos
const MAX_FALLOS  = 5;      // intentos fallidos antes de bloquear
const BLOQUEO_SEG = 600;    // 10 minutos
const ITERACIONES = 500;    // rondas de cifrado de la clave
const MIN_CLAVE   = 6;

/* ============================ MENÚ DE LA HOJA ============================ */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Evaluaciones")
    .addItem("Crear administrador", "crearAdministrador")
    .addItem("Forzar actualización en los celulares", "forzarActualizacion")
    .addItem("Procesar recepción ahora", "procesarRecepcionAhora")
    .addItem("Cerrar campañas vencidas ahora", "cerrarCampanasAhora")
    .addToUi();
}

// Úsalo si cambiaste algo directamente en las hojas (Maestra, Usuarios, Plantillas, Umbrales).
function forzarActualizacion() {
  subirVersion_();
  SpreadsheetApp.getUi().alert("Listo. Los celulares descargarán los cambios la próxima vez que se conecten.");
}

// Se usa UNA vez, para crear la primera cuenta de administrador.
function crearAdministrador() {
  const ui = SpreadsheetApp.getUi();
  const pedir = (texto) => {
    const r = ui.prompt(texto);
    return r.getSelectedButton() === ui.Button.OK ? r.getResponseText() : null;
  };
  const dni = pedir("DNI (8 dígitos)");
  if (dni === null) return;
  const usuario = pedir("Usuario abreviado (minúsculas, sin espacios, ej. jhony)");
  if (usuario === null) return;
  const nombre = pedir("Nombre completo");
  if (nombre === null) return;
  const clave = pedir("Clave (mínimo " + MIN_CLAVE + " caracteres)");
  if (clave === null) return;
  const res = usuarioGuardar_({ dni: dni, usuario: usuario, nombre: nombre, rol: "admin", clave: clave, estatus: "ACTIVO" }, null);
  ui.alert(res.ok ? "Administrador creado. Ya puedes ingresar a la app." : res.error);
}

/* ============================ ENTRADA ============================ */

function doGet() {
  return salida({ ok: true, mensaje: "Receptor activo" });
}

function doPost(e) {
  // Las fotos pesan y tardan en Drive: no deben hacer esperar a los demás celulares, así que no usan el bloqueo general.
  try {
    const d0 = JSON.parse(e.postData.contents);
    if (d0 && (d0.accion === "foto_subir" || d0.accion === "acuerdo_archivo")) {
      const us0 = autenticar_(d0.token);
      if (!us0) return salida({ ok: false, error: "sesion" });
      return salida(d0.accion === "foto_subir" ? fotoSubir_(d0, us0) : acuerdoArchivo_(d0, us0));
    }
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);                       // evita choques si varios envían a la vez
  try {
    const d = JSON.parse(e.postData.contents);
    _VAR = null;

    if (d.accion === "login") return salida(login_(d));

    const us = autenticar_(d.token);
    if (!us) return salida({ ok: false, error: "sesion" });

    switch (d.accion) {
      case "sync":
        return salida(sync_(d, us));
      case "config_obtener":
        return salida(configObtener_(d, us));
      case "clave_cambiar":
        return salida(claveCambiar_(d, us));
      case "ptto_ver":
        return salida(pttoVer_(d, us));
      case "acuerdo_listar":
        return salida(acuerdoListar_(d, us));
      case "acuerdo_guardar":
        return salida(acuerdoGuardar_(d, us));
      case "acuerdo_anular":
        return salida(acuerdoAnular_(d, us));
      case "acuerdo_archivo_quitar":
        return salida(acuerdoArchivoQuitar_(d, us));
      case "supervision":
      case "ruta":
      case "exportar":
        if (us.rol === "supervisor") return salida(accionSup_(d, us));
        if (us.rol !== "admin") return salida({ ok: false, error: "No tienes permiso para esta acción" });
        return salida(accionAdmin_(d, us));
      case "usuario_listar":
      case "usuario_guardar":
      case "usuario_estado":
      case "ptto_cargar":
      case "maestra_guardar":
      case "maestra_importar":
      case "lote_estado":
      case "plantilla_guardar":
      case "umbral_guardar":
      case "umbral_importar":
      case "umbral_eliminar":
      case "area_guardar":
      case "area_eliminar":
      case "plantilla_estado":
      case "fundo_guardar":
      case "fundo_eliminar":
      case "variedad_guardar":
      case "variedad_eliminar":
      case "placa_guardar":
      case "placa_eliminar":
        if (us.rol !== "admin") return salida({ ok: false, error: "No tienes permiso para esta acción" });
        return salida(accionAdmin_(d, us));
      default:
        return salida({ ok: false, error: "acción desconocida" });
    }
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function salida(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================ UTILIDADES ============================ */

function limpiar_(s) {
  return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim();
}
// Texto sin tildes ni mayúsculas, para comparar ("NEPEÑA" = "nepena", "Benéficos" = "beneficos")
function normTxt_(s) {
  return String(s === undefined || s === null ? "" : s).toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
// Devuelve el valor oficial de la lista, "" si viene vacío, o null si no está en la lista.
function canon_(v, lista) {
  const n = normTxt_(v);
  if (!n) return "";
  for (let i = 0; i < lista.length; i++) if (normTxt_(lista[i]) === n) return lista[i];
  return null;
}
function numTxt_(v) {
  return String(v === undefined || v === null ? "" : v).replace(/\s/g, "").replace(",", ".");
}
function fallo_(msg) { return { ok: false, error: msg }; }
function tz_() { return Session.getScriptTimeZone(); }
function hoy_() { return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd"); }
function fechaTxt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), "yyyy-MM-dd");
  return limpiar_(v);
}
function fechaValida_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// Las hojas nuevas tienen 1000 filas y 26 columnas: hay que ampliarlas antes de escribir más allá.
function asegurarTamano_(sh, filas, cols) {
  if (sh.getMaxRows() < filas) sh.insertRowsAfter(sh.getMaxRows(), filas - sh.getMaxRows());
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
}
function versionCfg_() {
  return Number(PropertiesService.getScriptProperties().getProperty("CFG_VERSION") || 1);
}
function subirVersion_() {
  const v = versionCfg_() + 1;
  PropertiesService.getScriptProperties().setProperty("CFG_VERSION", String(v));
  return v;
}
function listaTexto_(v) {
  const a = Array.isArray(v) ? v : [];
  const out = [];
  a.forEach(x => { const s = limpiar_(x); if (s && out.indexOf(s) < 0) out.push(s); });
  return out;
}
function listaJson_(v) {
  try { const a = JSON.parse(String(v || "[]")); return Array.isArray(a) ? a.map(String) : []; }
  catch (e) { return []; }
}
function respaldo_(sh, nombre) {
  try {
    const copia = sh.copyTo(SpreadsheetApp.getActiveSpreadsheet());
    copia.setName(nombre);
  } catch (e) { /* si ya existe un respaldo con ese nombre, se sigue igual */ }
}

/* ============================ CIFRADO Y TOKENS ============================ */

function secreto_() {
  const p = PropertiesService.getScriptProperties();
  let s = p.getProperty("SECRETO");
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    p.setProperty("SECRETO", s);
  }
  return s;
}

function hex_(bytes) {
  return bytes.map(b => ("0" + (b & 255).toString(16)).slice(-2)).join("");
}

function hashClave_(clave, salt) {
  let h = salt + clave;
  for (let i = 0; i < ITERACIONES; i++) {
    h = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function firmar_(texto) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(texto, secreto_()));
}

function crearToken_(usuario, rol) {
  const cuerpo = Utilities.base64EncodeWebSafe(
    JSON.stringify({ u: usuario, r: rol, exp: Date.now() + DIAS_TOKEN * 86400000 }));
  return cuerpo + "." + firmar_(cuerpo);
}

function leerToken_(token) {
  if (!token || String(token).indexOf(".") < 0) return null;
  const partes = String(token).split(".");
  if (firmar_(partes[0]) !== partes[1]) return null;
  try {
    const d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString());
    return d.exp > Date.now() ? d : null;
  } catch (e) {
    return null;
  }
}

// Devuelve el usuario si el token es válido Y la cuenta sigue ACTIVA (se consulta la hoja cada vez,
// así un cambio de rol, de estatus o de accesos rige de inmediato en el servidor).
function autenticar_(token) {
  const t = leerToken_(token);
  if (!t) return null;
  const us = usuariosAuth_().find(x => x.usuario === t.u);
  return us && us.activo ? expandirSupervisor_(us) : null;
}
// El supervisor tiene acceso total a sus módulos: todas sus cartillas (y las fijas de Soporte) y todos los sub fundos.
// Se calcula en cada pedido, así una cartilla o un lote nuevo del módulo le llega sin tocar su usuario.
function expandirSupervisor_(us) {
  if (us.rol !== "supervisor") return us;
  const c = Object.assign({}, us);
  c.mods = us.plantillas.filter(x => x.indexOf("mod:") === 0).map(x => x.slice(4));
  const ids = plantillasCache_().filter(p => c.mods.indexOf((modulo_(p.mod_eval) || MODULOS[0]).id) >= 0).map(p => p.id);
  if (c.mods.indexOf("soporte") >= 0) ids.push(COMB_ID, ACU_ID, ACU_SEG, ACU_GER);
  if (us.plantillas.indexOf(PTTO_ID) >= 0) ids.push(PTTO_ID);
  c.plantillas = ids;
  const sf = {};
  maestraCache_().forEach(x => { if (x.sub_fundo) sf[x.sub_fundo] = 1; });
  c.subfundos = Object.keys(sf);
  return c;
}

/* ============================ USUARIOS ============================ */

function formatoUsuarios_(sh) {
  sh.getRange("A:F").setNumberFormat("@");    // texto: el DNI no pierde ceros y las claves cifradas no se vuelven números
  sh.getRange(1, 1, 1, USR_COLS.length).setValues([USR_COLS]).setFontWeight("bold");
  sh.setFrozenRows(1);
}

function hojaUsuarios_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_USR);
  if (!sh) {
    sh = ss.insertSheet(HOJA_USR);
    formatoUsuarios_(sh);
    return sh;
  }
  // Formato de la versión 4: la primera columna era "usuario"
  if (normTxt_(sh.getRange(1, 1, 1, 1).getValues()[0][0]) === "usuario") migrarUsuarios_(sh);
  return sh;
}

function migrarUsuarios_(sh) {
  const n = sh.getLastRow();
  const viejos = n > 1 ? sh.getRange(2, 1, n - 1, 7).getValues() : [];
  respaldo_(sh, "Usuarios_respaldo_v4");
  sh.clear();
  formatoUsuarios_(sh);
  const filas = viejos.filter(f => String(f[0]) !== "").map(f => [
    "", String(f[1]), String(f[2]), String(f[0]).trim().toLowerCase(), String(f[3]), String(f[4]),
    String(f[5]).trim().toUpperCase() === "SI" ? "ACTIVO" : "CERRADO", "[]", "[]", f[6]
  ]);
  if (filas.length) {
    asegurarTamano_(sh, filas.length + 1, USR_COLS.length);
    sh.getRange(2, 1, filas.length, USR_COLS.length).setValues(filas);
  }
  subirVersion_();     // los celulares deben volver a descargar su configuración
}

function usuarios_() {
  const sh = hojaUsuarios_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, USR_COLS.length).getValues()
    .map((f, i) => ({
      fila: i + 2,
      dni: String(f[0]).trim(),
      nombre: String(f[1]),
      rol: String(f[2]),
      usuario: String(f[3]).trim().toLowerCase(),
      salt: String(f[4]),
      hash: String(f[5]),
      estatus: String(f[6]).trim().toUpperCase() === "ACTIVO" ? "ACTIVO" : "CERRADO",
      subfundos: listaJson_(f[7]),
      plantillas: listaJson_(f[8]),
      creado: f[9]
    }))
    .filter(x => x.usuario !== "")
    .map(x => { x.activo = x.estatus === "ACTIVO"; return x; });
}

// Crea o actualiza un usuario. Si el usuario ya existe, la clave en blanco significa "no cambiar".
function usuarioGuardar_(d, admin) {
  const usuario = String(d.usuario || "").trim().toLowerCase();
  const dni = String(d.dni || "").replace(/\s/g, "");
  const nombre = limpiar_(d.nombre);
  const rol = String(d.rol || "");
  const estatus = canon_(String(d.estatus || "").trim() === "" ? "ACTIVO" : d.estatus, ESTATUS);
  const clave = String(d.clave || "");

  const lista = usuarios_();
  const previo = lista.find(x => x.usuario === usuario) || null;

  if (!previo && !/^[a-z0-9._-]{3,30}$/.test(usuario)) return fallo_("Usuario no válido: usa 3 a 30 letras minúsculas, números, punto, guion o guion bajo");
  if (!/^\d{8}$/.test(dni)) return fallo_("El DNI debe tener 8 dígitos");
  if (!nombre) return fallo_("Falta el nombre completo");
  if (rol !== "admin" && rol !== "evaluador" && rol !== "supervisor") return fallo_("Rol no válido");
  if (!estatus) return fallo_("Estatus no válido (usa ACTIVO o CERRADO)");
  if (!previo && clave.length < MIN_CLAVE) return fallo_("La clave debe tener al menos " + MIN_CLAVE + " caracteres");
  if (previo && clave && clave.length < MIN_CLAVE) return fallo_("La clave debe tener al menos " + MIN_CLAVE + " caracteres");
  if (lista.some(x => x.dni === dni && x.usuario !== usuario)) return fallo_("Ese DNI ya está registrado con otro usuario");
  if (admin && previo && previo.usuario === admin.usuario) {
    if (rol !== "admin") return fallo_("No puedes quitarte a ti mismo el rol de administrador");
    if (estatus !== "ACTIVO") return fallo_("No puedes cerrar tu propia cuenta");
  }

  // El administrador tiene todos los permisos: no necesita accesos asignados
  // El supervisor no lleva sub fundos ni cartillas sueltas: se guarda la lista de módulos como "mod:<id>" en la columna de plantillas.
  let subfundos = rol === "admin" || rol === "supervisor" ? [] : listaTexto_(d.subfundos);
  let plantillas = rol === "admin" ? [] : listaTexto_(d.plantillas);
  if (rol === "supervisor") {
    plantillas = [];
    listaTexto_(d.plantillas).forEach(x => {
      const m = x.indexOf("mod:") === 0 ? modulo_(x.slice(4)) : null;
      if (m && plantillas.indexOf("mod:" + m.id) < 0) plantillas.push("mod:" + m.id);
    });
    if (listaTexto_(d.plantillas).indexOf(PTTO_ID) >= 0) plantillas.push(PTTO_ID);     // permiso opcional: ver presupuesto de mano de obra
    if (!plantillas.filter(x => x.indexOf("mod:") === 0).length) return fallo_("Elige al menos un módulo para el supervisor");
  } else plantillas = plantillas.filter(x => x.indexOf("mod:") !== 0);

  const sh = hojaUsuarios_();
  const salt = clave ? Utilities.getUuid().replace(/-/g, "") : (previo ? previo.salt : "");
  const hash = clave ? hashClave_(clave, salt) : (previo ? previo.hash : "");
  const fila = [dni, nombre, rol, usuario, salt, hash, estatus, JSON.stringify(subfundos), JSON.stringify(plantillas),
                previo ? previo.creado : new Date()];
  if (previo) {
    sh.getRange(previo.fila, 1, 1, USR_COLS.length).setValues([fila]);
    if (clave) CacheService.getScriptCache().remove("fallos_" + usuario);
  } else {
    asegurarTamano_(sh, sh.getLastRow() + 1, USR_COLS.length);
    sh.appendRow(fila);
  }
  return { ok: true, version: subirVersion_() };
}

function login_(d) {
  const u = String(d.usuario || "").trim().toLowerCase();
  const clave = String(d.clave || "");
  const cache = CacheService.getScriptCache();
  const kf = "fallos_" + u;
  if (Number(cache.get(kf) || 0) >= MAX_FALLOS) return { ok: false, error: "bloqueado" };

  const us = usuarios_().find(x => x.usuario === u);
  if (!us || !us.activo || !us.hash || hashClave_(clave, us.salt) !== us.hash) {
    cache.put(kf, String(Number(cache.get(kf) || 0) + 1), BLOQUEO_SEG);
    return { ok: false, error: "credenciales" };
  }
  cache.remove(kf);
  return { ok: true, usuario: us.usuario, nombre: us.nombre, rol: us.rol, token: crearToken_(us.usuario, us.rol) };
}

// Cambio de clave por el propio usuario (necesita su clave actual). Los intentos fallidos cuentan para el bloqueo.
function claveCambiar_(d, us) {
  us = usuarios_().find(x => x.usuario === us.usuario) || us;      // la copia de autenticar_ no trae la clave cifrada: se lee fresca
  const actual = String(d.clave_actual || ""), nueva = String(d.clave_nueva || "");
  const cache = CacheService.getScriptCache();
  const kf = "fallos_" + us.usuario;
  if (Number(cache.get(kf) || 0) >= MAX_FALLOS) return fallo_("Demasiados intentos. Espera 10 minutos.");
  if (!us.hash || hashClave_(actual, us.salt) !== us.hash) {
    cache.put(kf, String(Number(cache.get(kf) || 0) + 1), BLOQUEO_SEG);
    return fallo_("La clave actual no es correcta");
  }
  if (nueva.length < MIN_CLAVE) return fallo_("La clave nueva debe tener al menos " + MIN_CLAVE + " caracteres");
  if (nueva === actual) return fallo_("La clave nueva debe ser distinta de la actual");
  cache.remove(kf);
  const salt = Utilities.getUuid().replace(/-/g, "");
  hojaUsuarios_().getRange(us.fila, 5, 1, 2).setValues([[salt, hashClave_(nueva, salt)]]);
  return { ok: true, token: crearToken_(us.usuario, us.rol) };
}

/* ============================ MAESTRA (PROGRAMA DE PRODUCCIÓN) ============================ */

function formatoMaestra_(sh) {
  sh.getRange("A:H").setNumberFormat("@");      // sede...válvula como texto (un lote "001" no pierde sus ceros)
  sh.getRange("L:T").setNumberFormat("@");      // variedad...id como texto; las fechas quedan AAAA-MM-DD
  sh.getRange(1, 1, 1, MAE_HEAD.length).setValues([MAE_HEAD]).setFontWeight("bold");
  sh.setFrozenRows(1);
}

function hojaMaestra_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_MAE);
  if (!sh) {
    sh = ss.insertSheet(HOJA_MAE);
    formatoMaestra_(sh);
    return sh;
  }
  // Formato de la versión 4: la primera columna era "id"
  if (normTxt_(sh.getRange(1, 1, 1, 1).getValues()[0][0]) === "id") migrarMaestra_(sh);
  // Hasta la versión 8 Sub_Fundo iba antes que Fundo y el PEP se unía con "/"
  else if (String(sh.getRange(1, 3, 1, 1).getValues()[0][0]) === "Sub_Fundo") migrarMaestraV9_(sh);
  return sh;
}
function migrarMaestraV9_(sh) {
  const n = sh.getLastRow();
  const filas = n > 1 ? sh.getRange(2, 1, n - 1, MAE_HEAD.length).getValues() : [];
  respaldo_(sh, "Maestra_respaldo_v8");
  sh.getRange(1, 1, 1, MAE_HEAD.length).setValues([MAE_HEAD]).setFontWeight("bold");
  if (filas.length) {
    sh.getRange(2, 1, filas.length, MAE_HEAD.length).setValues(filas.map(f => {
      const g = f.slice();
      g[2] = f[3]; g[3] = f[2];                                            // intercambia Sub_Fundo y Fundo (cada dato conserva su campo)
      if (String(f[19]) !== "") g[17] = [g[2], g[4], g[5]].map(limpiar_).join("-");   // PEP = Fundo-Módulo-Lote
      return g;
    }));
  }
  subirVersion_();
}

// v4: id, campana, fundo, modulo, lote, turno, valvula, area_ha, plantas, fecha_poda, inicio_cosecha, estado, fecha_cierre
function migrarMaestra_(sh) {
  const n = sh.getLastRow();
  const viejas = n > 1 ? sh.getRange(2, 1, n - 1, 13).getValues() : [];
  respaldo_(sh, "Maestra_respaldo_v4");
  sh.clear();
  formatoMaestra_(sh);
  const num = v => (v === "" || v === undefined || v === null) ? "" : Number(v);
  const filas = viejas.filter(f => String(f[0]) !== "").map(f => {
    const o = {
      sede: "", cultivo: "", sub_fundo: "",
      fundo: limpiar_(f[2]), modulo: limpiar_(f[3]), lote: limpiar_(f[4]), turno: limpiar_(f[5]), valvula: limpiar_(f[6]),
      area: num(f[7]), plantas: num(f[8]), variedad: "", etapa: "",
      inicio_campana: fechaTxt_(f[9]),            // la fecha de poda pasa a "Inicio de campaña"
      inicio_cosecha: fechaTxt_(f[10]), cierre_campana: fechaTxt_(f[12]),
      campana: limpiar_(f[1]),
      estado: String(f[11]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO",
      id: String(f[0])
    };
    completarCalculados_(o);
    return MAE_KEYS.map(k => o[k] === undefined ? "" : o[k]);
  });
  if (filas.length) {
    asegurarTamano_(sh, filas.length + 1, MAE_KEYS.length);
    sh.getRange(2, 1, filas.length, MAE_KEYS.length).setValues(filas);
  }
  subirVersion_();     // los celulares deben volver a descargar su configuración
}

// Densidad = plantas entre área; PEP = Fundo-Módulo-Lote
function completarCalculados_(o) {
  o.densidad = (o.area !== "" && o.area > 0 && o.plantas !== "") ? Math.round(o.plantas / o.area * 100) / 100 : "";
  o.pep = [o.fundo, o.modulo, o.lote].join("-");
  return o;
}

function claveFila_(o) {
  return [o.campana, o.fundo, o.modulo, o.lote, o.turno, o.valvula].map(x => limpiar_(x).toLowerCase()).join("|");
}
function claveLote_(o) {
  return [o.campana, o.fundo, o.modulo, o.lote].map(x => limpiar_(x).toLowerCase()).join("|");
}

function maestra_() {
  const sh = hojaMaestra_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  const num = v => (v === "" || v === undefined || v === null) ? "" : Number(v);
  return sh.getRange(2, 1, n - 1, MAE_KEYS.length).getValues()
    .filter(f => String(f[19]) !== "")
    .map(f => ({
      sede: limpiar_(f[0]), cultivo: limpiar_(f[1]), fundo: limpiar_(f[2]), sub_fundo: limpiar_(f[3]),
      modulo: limpiar_(f[4]), lote: limpiar_(f[5]), turno: limpiar_(f[6]), valvula: limpiar_(f[7]),
      area: num(f[8]), plantas: num(f[9]), densidad: num(f[10]),
      variedad: limpiar_(f[11]), etapa: limpiar_(f[12]),
      inicio_campana: fechaTxt_(f[13]), inicio_cosecha: fechaTxt_(f[14]), cierre_campana: fechaTxt_(f[15]),
      campana: limpiar_(f[16]), pep: limpiar_(f[17]),
      estado: String(f[18]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO",
      id: String(f[19])
    }));
}

function maestraEscribir_(lista) {
  PropertiesService.getScriptProperties().setProperty("CIERRE_DIA", "");      // el cambio puede traer campañas ya vencidas: se revisan en la próxima consulta
  const sh = hojaMaestra_();
  asegurarTamano_(sh, lista.length + 1, MAE_KEYS.length);
  const m = lista.map(o => MAE_KEYS.map(k => o[k] === undefined ? "" : o[k]));
  if (m.length) sh.getRange(2, 1, m.length, MAE_KEYS.length).setValues(m);
}

function validarFila_(o, previo) {
  const f = {};
  const sede = canon_(o.sede, SEDES);
  if (sede === null) return { error: "Sede no válida (usa: " + SEDES.join(", ") + ")" };
  f.sede = sede;
  ["cultivo", "sub_fundo", "fundo", "modulo", "lote", "turno", "valvula", "variedad", "campana"]
    .forEach(k => { f[k] = limpiar_(o[k]); });
  const req = { sede: "sede", cultivo: "cultivo", sub_fundo: "sub fundo", fundo: "fundo", modulo: "módulo",
                lote: "lote", turno: "turno", valvula: "válvula", campana: "campaña" };
  const falta = Object.keys(req).filter(k => !f[k]).map(k => req[k]);
  if (falta.length) return { error: "Falta: " + falta.join(", ") };

  const area = numTxt_(o.area);
  f.area = area === "" ? "" : Number(area);
  if (f.area !== "" && (isNaN(f.area) || f.area < 0)) return { error: "Área no válida" };
  const pl = numTxt_(o.plantas);
  f.plantas = pl === "" ? "" : Number(pl);
  if (f.plantas !== "" && (isNaN(f.plantas) || f.plantas < 0 || Math.floor(f.plantas) !== f.plantas)) return { error: "Plantas debe ser un número entero" };

  // Fundo y sub fundo deben existir en la maestra de Fundos (si ya hay fundos cargados), con la sede que les corresponde
  const catF = fundos_();
  if (catF.length) {
    const rf = catF.find(x => normTxt_(x.fundo) === normTxt_(f.fundo) && normTxt_(x.sub_fundo) === normTxt_(f.sub_fundo));
    if (!rf) return { error: "El fundo «" + f.fundo + "» con sub fundo «" + f.sub_fundo + "» no existe en la maestra de Fundos" };
    if (rf.sede !== f.sede) return { error: "El sub fundo " + rf.sub_fundo + " pertenece a la sede " + rf.sede };
    f.fundo = rf.fundo; f.sub_fundo = rf.sub_fundo;
  }
  // Cultivo y variedad deben existir en la maestra de Variedades (si ya hay variedades cargadas)
  const catV = variedades_();
  if (catV.length) {
    const rc = catV.find(x => normTxt_(x.cultivo) === normTxt_(f.cultivo));
    if (!rc) return { error: "El cultivo «" + f.cultivo + "» no existe en la maestra de Variedades" };
    f.cultivo = rc.cultivo;
  }
  const vc = variedadCanon_(f.cultivo, f.variedad);
  if (!vc.ok) return { error: vc.error };
  f.variedad = vc.valor;

  const etapa = canon_(o.etapa, ETAPAS);
  if (etapa === null) return { error: "Etapa no válida (usa M o I)" };
  f.etapa = etapa;

  const fechas = { inicio_campana: "Inicio de campaña", inicio_cosecha: "Inicio de cosecha", cierre_campana: "Cierre de campaña" };
  for (const k of Object.keys(fechas)) {
    f[k] = fechaTxt_(o[k]);
    if (f[k] && !fechaValida_(f[k])) return { error: fechas[k] + " no válida (usa AAAA-MM-DD)" };
  }
  if (f.inicio_campana && f.inicio_cosecha && f.inicio_cosecha < f.inicio_campana) return { error: "El inicio de cosecha no puede ser antes del inicio de campaña" };
  if (f.inicio_campana && f.cierre_campana && f.cierre_campana < f.inicio_campana) return { error: "El cierre de campaña no puede ser antes del inicio" };

  const vacio = o.estado === undefined || o.estado === null || String(o.estado).trim() === "";
  const est = canon_(vacio ? (previo ? previo.estado : "ACTIVO") : o.estado, ESTADOS);
  if (!est) return { error: "Estado de campaña no válido (usa ACTIVO o CERRADO)" };
  f.estado = est;
  if (est === "CERRADO" && !f.cierre_campana) f.cierre_campana = hoy_();

  completarCalculados_(f);
  return { fila: f };
}

function maestraGuardar_(o) {
  o = o || {};
  const lista = maestra_();
  const previo = o.id ? (lista.find(x => x.id === String(o.id)) || null) : null;
  if (o.id && !previo) return fallo_("La fila ya no existe");
  const v = validarFila_(o, previo);
  if (v.error) return fallo_(v.error);
  const f = v.fila, k = claveFila_(f);
  if (lista.some(x => (!previo || x.id !== previo.id) && claveFila_(x) === k)) return fallo_("Ya existe esa válvula en esa campaña");
  if (previo) {
    f.id = previo.id;
    lista[lista.findIndex(x => x.id === previo.id)] = f;
  } else {
    f.id = Utilities.getUuid();
    lista.push(f);
  }
  maestraEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}

function maestraImportar_(filas) {
  const lista = maestra_();
  const idx = {};
  lista.forEach((x, i) => idx[claveFila_(x)] = i);
  let nuevos = 0, actualizados = 0;
  const errores = [];
  (filas || []).forEach((o, n) => {
    const i0 = idx[claveFila_(o)];
    const v = validarFila_(o, i0 === undefined ? null : lista[i0]);
    if (v.error) { errores.push({ n: o._n || n + 1, error: v.error }); return; }
    const f = v.fila, k = claveFila_(f);
    if (k in idx) {
      f.id = lista[idx[k]].id;
      lista[idx[k]] = f; actualizados++;
    } else {
      f.id = Utilities.getUuid();
      idx[k] = lista.length; lista.push(f); nuevos++;
    }
  });
  if (nuevos || actualizados) maestraEscribir_(lista);
  return { ok: true, nuevos: nuevos, actualizados: actualizados, errores: errores,
           version: (nuevos || actualizados) ? subirVersion_() : versionCfg_() };
}

// Cierra o reabre TODAS las válvulas de un lote (dentro de una campaña).
function loteEstado_(d) {
  const estado = canon_(d.estado, ESTADOS);
  if (!estado) return fallo_("Estado no válido");
  const k = claveLote_(d);
  const lista = maestra_();
  let n = 0;
  lista.forEach(x => {
    if (claveLote_(x) === k) {
      x.estado = estado;
      if (estado === "CERRADO") { if (!x.cierre_campana) x.cierre_campana = hoy_(); }
      else x.cierre_campana = "";
      n++;
    }
  });
  if (!n) return fallo_("Lote no encontrado");
  maestraEscribir_(lista);
  return { ok: true, filas: n, version: subirVersion_() };
}

/* ============================ UMBRALES ============================ */

function formatoUmbrales_(sh) {
  sh.getRange("A:D").setNumberFormat("@");
  sh.getRange("F:F").setNumberFormat("@");
  sh.getRange("H:I").setNumberFormat("@");
  sh.getRange(1, 1, 1, UMB_HEAD.length).setValues([UMB_HEAD]).setFontWeight("bold");
  sh.setFrozenRows(1);
}

function hojaUmbrales_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_UMB);
  if (!sh) {
    sh = ss.insertSheet(HOJA_UMB);
    formatoUmbrales_(sh);
  } else if (String(sh.getRange(1, 1, 1, 1).getValues()[0][0]) === "Grupo") {
    migrarUmbralesV11_(sh);
  }
  return sh;
}

// Hasta la versión 10 la hoja no tenía la columna Cultivo (la primera era Grupo).
// Se guarda una copia de respaldo. Si la maestra de Variedades tiene un solo cultivo, se asigna a los umbrales existentes;
// si tiene varios (o ninguno), quedan en blanco y el administrador los completa al editarlos.
function migrarUmbralesV11_(sh) {
  const n = sh.getLastRow();
  const viejas = n > 1 ? sh.getRange(2, 1, n - 1, 8).getValues().filter(f => String(f[7]) !== "") : [];
  const cult = [...new Set(variedades_().map(x => x.cultivo).filter(Boolean))];
  const unico = cult.length === 1 ? cult[0] : "";
  respaldo_(sh, "Umbrales_respaldo_v10");
  const nuevas = viejas.map(f => [unico, f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7]]);
  sh.clear();
  formatoUmbrales_(sh);
  asegurarTamano_(sh, Math.max(nuevas.length + 1, 2), UMB_HEAD.length);
  if (nuevas.length) sh.getRange(2, 1, nuevas.length, UMB_HEAD.length).setValues(nuevas);
  subirVersion_();
}

function umbrales_() {
  const sh = hojaUmbrales_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, UMB_HEAD.length).getValues()
    .filter(f => String(f[8]) !== "")
    .map(f => ({
      cultivo: limpiar_(f[0]), grupo: limpiar_(f[1]), variable: limpiar_(f[2]), item: limpiar_(f[3]),
      umbral: f[4] === "" ? "" : Number(f[4]), organo: limpiar_(f[5]),
      semana: f[6] === "" ? "" : Number(f[6]), campana: limpiar_(f[7]), id: String(f[8])
    }));
}

function umbralesEscribir_(lista) {
  const sh = hojaUmbrales_();
  const previas = Math.max(sh.getLastRow() - 1, 0);
  asegurarTamano_(sh, Math.max(lista.length, previas) + 1, UMB_HEAD.length);
  const m = lista.map(o => [o.cultivo, o.grupo, o.variable, o.item, o.umbral, o.organo, o.semana, o.campana, o.id]);
  // si hay menos filas que antes (se eliminó alguna), se limpian las que sobran
  for (let i = lista.length; i < previas; i++) m.push(["", "", "", "", "", "", "", "", ""]);
  if (m.length) sh.getRange(2, 1, m.length, UMB_HEAD.length).setValues(m);
}

function claveUmb_(o) {
  return [o.cultivo, o.grupo, o.variable, o.item, o.organo, o.semana, o.campana].map(x => limpiar_(x).toLowerCase()).join("|");
}

function validarUmbral_(o) {
  const grupo = canon_(o.grupo, GRUPOS);
  if (grupo === null) return { error: "Grupo no válido (usa: " + GRUPOS.join(", ") + ")" };
  const organo = canon_(o.organo, ORGANOS);
  if (organo === null) return { error: "Órgano evaluado no válido (usa: " + ORGANOS.join(", ") + ")" };
  const f = { cultivo: limpiar_(o.cultivo), grupo: grupo, variable: limpiar_(o.variable), item: limpiar_(o.item), organo: organo, campana: limpiar_(o.campana) };
  const um = numTxt_(o.umbral), se = numTxt_(o.semana);
  const falta = [];
  if (!f.cultivo) falta.push("cultivo");
  if (!f.grupo) falta.push("grupo");
  if (!f.variable) falta.push("variable");
  if (!f.item) falta.push("ítem");
  if (um === "") falta.push("umbral");
  if (!f.organo) falta.push("órgano evaluado");
  if (se === "") falta.push("semana de cultivo");
  if (!f.campana) falta.push("campaña");
  if (falta.length) return { error: "Falta: " + falta.join(", ") };
  // el cultivo debe existir en la maestra de Variedades (si ya hay variedades cargadas)
  const catV = variedades_();
  if (catV.length) {
    const rc = catV.find(x => normTxt_(x.cultivo) === normTxt_(f.cultivo));
    if (!rc) return { error: "El cultivo «" + f.cultivo + "» no existe en la maestra de Variedades" };
    f.cultivo = rc.cultivo;
  }
  f.umbral = Number(um);
  if (isNaN(f.umbral) || f.umbral < 0) return { error: "Umbral no válido (debe ser un número desde 0)" };
  f.semana = Number(se);
  if (isNaN(f.semana) || Math.floor(f.semana) !== f.semana || f.semana < 0 || f.semana > 100) return { error: "Semana de cultivo no válida (entero entre 0 y 100)" };
  return { fila: f };
}

function umbralGuardar_(o) {
  o = o || {};
  const lista = umbrales_();
  const previo = o.id ? (lista.find(x => x.id === String(o.id)) || null) : null;
  if (o.id && !previo) return fallo_("El umbral ya no existe");
  const v = validarUmbral_(o);
  if (v.error) return fallo_(v.error);
  const f = v.fila, k = claveUmb_(f);
  if (lista.some(x => (!previo || x.id !== previo.id) && claveUmb_(x) === k)) return fallo_("Ya existe un umbral igual (mismo cultivo, grupo, variable, ítem, órgano, semana y campaña)");
  if (previo) { f.id = previo.id; lista[lista.findIndex(x => x.id === previo.id)] = f; }
  else { f.id = Utilities.getUuid(); lista.push(f); }
  umbralesEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}

function umbralImportar_(filas) {
  const lista = umbrales_();
  const idx = {};
  lista.forEach((x, i) => idx[claveUmb_(x)] = i);
  let nuevos = 0, actualizados = 0;
  const errores = [];
  (filas || []).forEach((o, n) => {
    const v = validarUmbral_(o);
    if (v.error) { errores.push({ n: o._n || n + 1, error: v.error }); return; }
    const f = v.fila, k = claveUmb_(f);
    if (k in idx) { f.id = lista[idx[k]].id; lista[idx[k]] = f; actualizados++; }
    else { f.id = Utilities.getUuid(); idx[k] = lista.length; lista.push(f); nuevos++; }
  });
  if (nuevos || actualizados) umbralesEscribir_(lista);
  return { ok: true, nuevos: nuevos, actualizados: actualizados, errores: errores,
           version: (nuevos || actualizados) ? subirVersion_() : versionCfg_() };
}

function umbralEliminar_(id) {
  const lista = umbrales_();
  const i = lista.findIndex(x => x.id === String(id || ""));
  if (i < 0) return fallo_("El umbral ya no existe");
  lista.splice(i, 1);
  umbralesEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}


/* ============================ CATÁLOGOS DEL MÓDULO AGRÍCOLA ============================ */

function hojaCat_(nombre, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.getRange("A:" + String.fromCharCode(64 + head.length)).setNumberFormat("@");
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function catLeer_(nombre, head) {
  const sh = hojaCat_(nombre, head);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, head.length).getValues().filter(f => String(f[head.length - 1]) !== "");
}
function catEscribir_(nombre, head, matriz) {
  const sh = hojaCat_(nombre, head);
  const previas = Math.max(sh.getLastRow() - 1, 0);
  asegurarTamano_(sh, Math.max(matriz.length, previas) + 1, head.length);
  const vacia = head.map(() => "");
  const m = matriz.slice();
  for (let i = matriz.length; i < previas; i++) m.push(vacia);
  if (m.length) sh.getRange(2, 1, m.length, head.length).setValues(m);
}

function migrarFundos_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_FUN);
  if (!sh) return;
  const h0 = String(sh.getRange(1, 1, 1, 1).getValues()[0][0]);
  if (h0 !== "Unidad de negocio") return;                  // formato anterior (v8): unidad de negocio, sede, sub fundo, fundo, centro de costo
  const n = sh.getLastRow();
  const k = String(sh.getRange(1, 5, 1, 1).getValues()[0][0]) === "Estado" ? 0 : 1;   // v7 no tenía centro de costo
  const viejas = n > 1 ? sh.getRange(2, 1, n - 1, 7).getValues() : [];
  const nuevas = viejas.map(f => k ? [f[1], f[3], f[2], f[4], f[5], f[6]] : [f[1], f[3], f[2], "", f[4], f[5]]).filter(f => String(f[5]) !== "");
  respaldo_(sh, "Fundos_respaldo_v8");
  sh.clear();
  sh.getRange("A:F").setNumberFormat("@");
  asegurarTamano_(sh, Math.max(nuevas.length + 1, 2), FUN_HEAD.length);
  sh.getRange(1, 1, 1, FUN_HEAD.length).setValues([FUN_HEAD]).setFontWeight("bold");
  if (nuevas.length) sh.getRange(2, 1, nuevas.length, FUN_HEAD.length).setValues(nuevas);
  subirVersion_();
}
function fundos_() {
  migrarFundos_();
  return catLeer_(HOJA_FUN, FUN_HEAD).map(f => ({
    sede: limpiar_(f[0]), fundo: limpiar_(f[1]), sub_fundo: limpiar_(f[2]), centro_costo: limpiar_(f[3]),
    estado: String(f[4]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO", id: String(f[5]) }));
}
function fundosEscribir_(l) { catEscribir_(HOJA_FUN, FUN_HEAD, l.map(x => [x.sede, x.fundo, x.sub_fundo, x.centro_costo || "", x.estado, x.id])); }

// Jerarquía: sede > fundo > sub fundo (cada fila es un sub fundo). El centro de costo es del sub fundo.
function fundoGuardar_(f) {
  f = f || {};
  const lista = fundos_();
  const previo = f.id ? (lista.find(x => x.id === String(f.id)) || null) : null;
  if (f.id && !previo) return fallo_("El fundo ya no existe");
  const sede = canon_(f.sede, SEDES);
  if (sede === null) return fallo_("Sede no válida (usa: " + SEDES.join(", ") + ")");
  const estado = canon_(f.estado || "ACTIVO", ESTADOS);
  if (!estado) return fallo_("Estado no válido (usa ACTIVO o CERRADO)");
  const o = { sede: sede, fundo: limpiar_(f.fundo), sub_fundo: limpiar_(f.sub_fundo), centro_costo: limpiar_(f.centro_costo), estado: estado };
  const falta = [];
  if (!o.sede) falta.push("sede");
  if (!o.fundo) falta.push("fundo");
  if (!o.sub_fundo) falta.push("sub fundo");
  if (falta.length) return fallo_("Falta: " + falta.join(", "));
  if (o.centro_costo && !/^[A-Za-z0-9._\-\/]{1,20}$/.test(o.centro_costo)) return fallo_("Centro de costo no válido (letras, números, guion o punto; máximo 20)");
  const otras = lista.filter(x => !previo || x.id !== previo.id);
  const mismo = otras.find(x => normTxt_(x.sub_fundo) === normTxt_(o.sub_fundo));
  if (mismo) return fallo_(normTxt_(mismo.fundo) === normTxt_(o.fundo) && mismo.sede === o.sede ? "Ya existe ese sub fundo en ese fundo" : "El sub fundo " + mismo.sub_fundo + " ya pertenece al fundo " + mismo.fundo + " (" + mismo.sede + ")");
  // un mismo fundo pertenece a una sola sede
  const otraSede = otras.find(x => normTxt_(x.fundo) === normTxt_(o.fundo) && x.sede !== o.sede);
  if (otraSede) return fallo_("El fundo " + otraSede.fundo + " ya está en la sede " + otraSede.sede);
  if (previo) { o.id = previo.id; lista[lista.findIndex(x => x.id === previo.id)] = o; }
  else { o.id = Utilities.getUuid(); lista.push(o); }
  fundosEscribir_(lista);
  // las placas de este sub fundo siguen su nombre y su centro de costo
  if (previo && (previo.sub_fundo !== o.sub_fundo || previo.centro_costo !== o.centro_costo)) {
    const pl = placas_(true);
    let cambio = false;
    pl.forEach(x => { if (x.sub_fundo === previo.sub_fundo) { x.sub_fundo = o.sub_fundo; x.centro_costo = o.centro_costo; cambio = true; } });
    if (cambio) placasEscribir_(pl);
  }
  return { ok: true, version: subirVersion_() };
}
function fundoEliminar_(id) {
  const lista = fundos_();
  const i = lista.findIndex(x => x.id === String(id || ""));
  if (i < 0) return fallo_("El fundo ya no existe");
  if (placas_(true).some(p => p.sub_fundo === lista[i].sub_fundo))
    return fallo_("Hay placas asignadas a este sub fundo: cámbialas primero");
  lista.splice(i, 1);
  fundosEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}

/* ---------- Áreas (módulo Soporte) ---------- */
function areas_() {
  return catLeer_(HOJA_ARE, ARE_HEAD).map(f => ({
    nombre: limpiar_(f[0]), estado: String(f[1]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO", id: String(f[2]) }));
}
function areasEscribir_(l) { catEscribir_(HOJA_ARE, ARE_HEAD, l.map(x => [x.nombre, x.estado, x.id])); }
function areaGuardar_(f) {
  f = f || {};
  const lista = areas_();
  const previa = f.id ? (lista.find(x => x.id === String(f.id)) || null) : null;
  if (f.id && !previa) return fallo_("El área ya no existe");
  const nombre = limpiar_(f.nombre);
  if (!nombre) return fallo_("Falta: área");
  const estado = canon_(f.estado || "ACTIVO", ESTADOS);
  if (!estado) return fallo_("Estado no válido (usa ACTIVO o CERRADO)");
  if (lista.some(x => (!previa || x.id !== previa.id) && normTxt_(x.nombre) === normTxt_(nombre))) return fallo_("Ya existe esa área");
  if (previa) {
    lista[lista.findIndex(x => x.id === previa.id)] = { nombre: nombre, estado: estado, id: previa.id };
    if (previa.nombre !== nombre) {          // las placas siguen al área si se le cambia el nombre
      const pl = placas_(true);
      let cambio = false;
      pl.forEach(x => { if (x.area === previa.nombre) { x.area = nombre; cambio = true; } });
      if (cambio) placasEscribir_(pl);
    }
  } else lista.push({ nombre: nombre, estado: estado, id: Utilities.getUuid() });
  areasEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}
function areaEliminar_(id) {
  const lista = areas_();
  const i = lista.findIndex(x => x.id === String(id || ""));
  if (i < 0) return fallo_("El área ya no existe");
  if (placas_(true).some(p => p.area === lista[i].nombre)) return fallo_("Hay placas en esta área: cámbialas primero");
  lista.splice(i, 1);
  areasEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}


/* ---------- Variedades por cultivo (módulo Agrícola) ---------- */
function variedades_() {
  if (_VAR) return _VAR;
  _VAR = catLeer_(HOJA_VAR, VAR_HEAD).map(f => ({
    cultivo: limpiar_(f[0]), variedad: limpiar_(f[1]),
    estado: String(f[2]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO", id: String(f[3]) }));
  return _VAR;
}
function variedadesEscribir_(l) { _VAR = null; catEscribir_(HOJA_VAR, VAR_HEAD, l.map(x => [x.cultivo, x.variedad, x.estado, x.id])); }
function variedadGuardar_(f) {
  f = f || {};
  const lista = variedades_().slice();
  const previa = f.id ? (lista.find(x => x.id === String(f.id)) || null) : null;
  if (f.id && !previa) return fallo_("La variedad ya no existe");
  const o = { cultivo: limpiar_(f.cultivo), variedad: limpiar_(f.variedad), estado: canon_(f.estado || "ACTIVO", ESTADOS) };
  if (!o.cultivo) return fallo_("Falta: cultivo");
  if (!o.variedad) return fallo_("Falta: variedad");
  if (!o.estado) return fallo_("Estado no válido (usa ACTIVO o CERRADO)");
  const k = x => normTxt_(x.cultivo) + "|" + normTxt_(x.variedad);
  if (lista.some(x => (!previa || x.id !== previa.id) && k(x) === k(o))) return fallo_("Ya existe esa variedad en ese cultivo");
  // un mismo cultivo se escribe siempre igual: se toma la escritura de la variedad ya registrada
  const mismo = lista.find(x => normTxt_(x.cultivo) === normTxt_(o.cultivo) && (!previa || x.id !== previa.id));
  if (mismo) o.cultivo = mismo.cultivo;
  if (previa) { o.id = previa.id; lista[lista.findIndex(x => x.id === previa.id)] = o; }
  else { o.id = Utilities.getUuid(); lista.push(o); }
  variedadesEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}
function variedadEliminar_(id) {
  const lista = variedades_().slice();
  const i = lista.findIndex(x => x.id === String(id || ""));
  if (i < 0) return fallo_("La variedad ya no existe");
  lista.splice(i, 1);
  variedadesEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}
// Si el cultivo tiene variedades en la maestra, la variedad del programa debe ser una de ellas (sin importar tildes ni mayúsculas).
// Si el cultivo no tiene variedades registradas, se acepta lo escrito.
function variedadCanon_(cultivo, variedad) {
  const v = limpiar_(variedad);
  if (!v) return { ok: true, valor: "" };
  const del = variedades_().filter(x => x.estado === "ACTIVO" && normTxt_(x.cultivo) === normTxt_(cultivo));
  if (!del.length) return { ok: true, valor: v };
  const h = del.find(x => normTxt_(x.variedad) === normTxt_(v));
  return h ? { ok: true, valor: h.variedad }
           : { ok: false, error: "Variedad no válida para " + cultivo + " (usa: " + del.map(x => x.variedad).join(", ") + ")" };
}

/* ---------- Placas (módulo Soporte) ---------- */
const normPlaca_ = s => String(s === undefined || s === null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "");
function migrarPlacas_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_PLC);
  if (!sh) return;
  const h = [3, 5, 6].map(c => String(sh.getRange(1, c + 1, 1, 1).getValues()[0][0]));
  const v7 = h[0] === "Estado", v8 = h[1] === "Fundo";
  if (!v7 && !v8) return;                                  // ya está en el formato actual
  const n = sh.getLastRow();
  const cols = v7 ? 5 : 10;
  const viejas = n > 1 ? sh.getRange(2, 1, n - 1, cols).getValues().filter(f => String(f[cols - 1]) !== "") : [];
  const subs = {};
  fundos_().forEach(x => { subs[normTxt_(x.sub_fundo)] = x; });
  const nuevas = viejas.map(f => {
    if (v7) return [f[0], f[1], f[2], "", "", "", "", "", "", f[3], f[4]];
    const sf = subs[normTxt_(f[5])];                       // el "fundo" de la v8 solo se conserva si coincide con un sub fundo
    return [f[0], f[1], f[2], f[3], f[4], sf ? sf.sub_fundo : "", "", sf ? sf.centro_costo : "", f[7], f[8], f[9]];
  });
  respaldo_(sh, "Placas_respaldo_v8");
  sh.clear();
  asegurarTamano_(sh, Math.max(nuevas.length + 1, 2), PLC_HEAD.length);
  sh.getRange("A:I").setNumberFormat("@");
  sh.getRange(1, 1, 1, PLC_HEAD.length).setValues([PLC_HEAD]).setFontWeight("bold");
  if (nuevas.length) sh.getRange(2, 1, nuevas.length, PLC_HEAD.length).setValues(nuevas);
  subirVersion_();
}
// El centro de costo siempre es el actual del sub fundo (salvo que se pida solo lo guardado, para reescribir la hoja)
function placas_(crudo) {
  migrarPlacas_();
  const cc = {};
  if (!crudo) fundos_().forEach(f => { cc[f.sub_fundo] = f.centro_costo; });
  return catLeer_(HOJA_PLC, PLC_HEAD).map(f => {
    const sub = limpiar_(f[5]);
    const cap = Number(f[8]);
    return { placa: limpiar_(f[0]).toUpperCase(), chofer: limpiar_(f[1]), tipo_unidad: limpiar_(f[2]), tipo_combustible: limpiar_(f[3]),
      cod_sap: limpiar_(f[4]), sub_fundo: sub, area: limpiar_(f[6]),
      centro_costo: crudo ? limpiar_(f[7]) : (cc[sub] !== undefined ? cc[sub] : limpiar_(f[7])),
      capacidad: (f[8] === "" || isNaN(cap)) ? "" : cap,
      estado: String(f[9]).trim().toUpperCase() === "CERRADO" ? "CERRADO" : "ACTIVO", id: String(f[10]) };
  });
}
function placasEscribir_(l) {
  const sh = hojaCat_(HOJA_PLC, PLC_HEAD);
  catEscribir_(HOJA_PLC, PLC_HEAD, l.map(x => [x.placa, x.chofer, x.tipo_unidad, x.tipo_combustible || "", x.cod_sap || "", x.sub_fundo || "", x.area || "", x.centro_costo || "", x.capacidad === undefined ? "" : x.capacidad, x.estado, x.id]));
  sh.getRange("A:I").setNumberFormat("@");
}
function placaGuardar_(f) {
  f = f || {};
  const lista = placas_(true);
  const previa = f.id ? (lista.find(x => x.id === String(f.id)) || null) : null;
  if (f.id && !previa) return fallo_("La placa ya no existe");
  const comb = canon_(f.tipo_combustible, COMBUSTIBLES);
  if (comb === null) return fallo_("Tipo de combustible no válido (usa: " + COMBUSTIBLES.join(", ") + ")");
  const capT = numTxt_(f.capacidad);
  const o = { placa: limpiar_(f.placa).toUpperCase(), chofer: limpiar_(f.chofer), tipo_unidad: limpiar_(f.tipo_unidad), tipo_combustible: comb,
              cod_sap: limpiar_(f.cod_sap), sub_fundo: limpiar_(f.sub_fundo), area: limpiar_(f.area),
              capacidad: capT === "" ? "" : Number(capT), estado: canon_(f.estado || "ACTIVO", ESTADOS) };
  const falta = [];
  if (!o.placa) falta.push("placa");
  if (!o.chofer) falta.push("chofer");
  if (!o.tipo_unidad) falta.push("tipo de unidad");
  if (!o.tipo_combustible) falta.push("tipo de combustible");
  if (!o.cod_sap) falta.push("código SAP del combustible");
  if (!o.sub_fundo) falta.push("sub fundo");
  if (!o.area) falta.push("área");
  if (o.capacidad === "") falta.push("capacidad máxima");
  if (falta.length) return fallo_("Falta: " + falta.join(", "));
  if (normPlaca_(o.placa).length < 5) return fallo_("Placa no válida");
  if (!/^[A-Za-z0-9._\-\/]{1,20}$/.test(o.cod_sap)) return fallo_("Código SAP no válido (letras, números, guion o punto; máximo 20)");
  if (isNaN(o.capacidad) || o.capacidad <= 0 || o.capacidad > 2000) return fallo_("Capacidad máxima no válida (galones, mayor que 0)");
  if (!o.estado) return fallo_("Estado no válido (usa ACTIVO o CERRADO)");
  const fu = fundos_().find(x => normTxt_(x.sub_fundo) === normTxt_(o.sub_fundo));
  if (!fu) return fallo_("El sub fundo no existe: agrégalo primero en Agrícola > Fundos");
  o.sub_fundo = fu.sub_fundo;
  if (!fu.centro_costo) return fallo_("El sub fundo " + fu.sub_fundo + " no tiene centro de costo: agrégalo en Agrícola > Fundos");
  o.centro_costo = fu.centro_costo;
  const ar = areas_().find(x => normTxt_(x.nombre) === normTxt_(o.area));
  if (!ar) return fallo_("El área no existe: agrégala primero en Soporte > Áreas");
  o.area = ar.nombre;
  if (lista.some(x => (!previa || x.id !== previa.id) && normPlaca_(x.placa) === normPlaca_(o.placa))) return fallo_("Ya existe esa placa");
  // Un mismo tipo de combustible tiene un único código SAP: al crear una placa o cambiar su combustible debe coincidir;
  // al cambiar el código sin cambiar el combustible, se actualiza en todas las placas de ese combustible.
  const otras = lista.filter(x => (!previa || x.id !== previa.id) && x.tipo_combustible === o.tipo_combustible && x.cod_sap);
  const distinto = otras.filter(x => x.cod_sap !== o.cod_sap);
  let actualizadas = 0;
  if (distinto.length) {
    if (previa && previa.tipo_combustible === o.tipo_combustible && previa.cod_sap !== o.cod_sap) {
      lista.forEach(x => { if (x.tipo_combustible === o.tipo_combustible && x.id !== previa.id && x.cod_sap !== o.cod_sap) { x.cod_sap = o.cod_sap; actualizadas++; } });
    } else {
      return fallo_(o.tipo_combustible + " ya usa el código SAP " + distinto[0].cod_sap + " en otras placas. Para cambiarlo, edita una de esas placas.");
    }
  }
  if (previa) { o.id = previa.id; lista[lista.findIndex(x => x.id === previa.id)] = o; }
  else { o.id = Utilities.getUuid(); lista.push(o); }
  placasEscribir_(lista);
  return { ok: true, version: subirVersion_(), actualizadas: actualizadas };
}
function placaEliminar_(id) {
  const lista = placas_(true);
  const i = lista.findIndex(x => x.id === String(id || ""));
  if (i < 0) return fallo_("La placa ya no existe");
  lista.splice(i, 1);
  placasEscribir_(lista);
  return { ok: true, version: subirVersion_() };
}

/* ============================ PLANTILLAS ============================ */

function campoInicial_(clave, nombre, tipo, grupo, extra) {
  return Object.assign({ clave: clave, nombre: nombre, tipo: tipo, grupo: grupo, obligatorio: true,
    min: "", max: "", defecto: "", opciones: [], ayuda: "", unidad: "", recordar: false, activo: true }, extra || {});
}

function plantillaInicial_() {
  const g = "Plagas";
  return [
    campoInicial_("organo_evaluado", "Órgano evaluado", "lista", "Datos de la evaluación",
      { opciones: ["Hoja", "Brote", "Flor", "Fruto"], recordar: true }),
    campoInicial_("mosca_blanca", "Mosca blanca", "conteo", g, { min: 0, defecto: 0 }),
    campoInicial_("trips", "Trips", "conteo", g, { min: 0, defecto: 0 }),
    campoInicial_("aranita_roja", "Arañita roja", "conteo", g, { min: 0, defecto: 0 }),
    campoInicial_("pulgon", "Pulgón", "conteo", g, { min: 0, defecto: 0 }),
    campoInicial_("minador_hoja", "Minador de hoja", "conteo", g, { min: 0, defecto: 0 }),
    campoInicial_("cochinilla", "Cochinilla", "conteo", g, { min: 0, defecto: 0 })
  ];
}

function hojaPlantillas_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_PLA);
  if (!sh) {
    sh = ss.insertSheet(HOJA_PLA);
    sh.getRange(1, 1, 1, PLA_COLS.length).setValues([PLA_COLS]).setFontWeight("bold");
    sh.setFrozenRows(1);
    sh.getRange("A:E").setNumberFormat("@");
    sh.appendRow(["fitosanidad", "Evaluación fitosanitaria - Plagas", 1, "SI",
                  JSON.stringify(plantillaInicial_()), new Date(), "fitosanidad"]);
  } else {
    if (String(sh.getRange(1, PLA_COL_MOD, 1, 1).getValues()[0][0]) === "") {
      // Hoja de la versión 5: se agrega la columna del módulo y todo lo existente es de Fitosanidad
      const n = sh.getLastRow();
      sh.getRange(1, PLA_COL_MOD, 1, 1).setValues([[PLA_COLS[PLA_COL_MOD - 1]]]).setFontWeight("bold");
      if (n > 1) {
        const col = [];
        for (let i = 2; i <= n; i++) col.push(["fitosanidad"]);
        sh.getRange(2, PLA_COL_MOD, n - 1, 1).setValues(col);
      }
      subirVersion_();
    }
    if (sh.getMaxColumns() < PLA_COL_CFG) asegurarTamano_(sh, 1, PLA_COL_CFG);
    if (String(sh.getRange(1, PLA_COL_CFG, 1, 1).getValues()[0][0]) === "") {
      // Hoja de la versión 11 o anterior: columna de configuración (vacía = encabezado completo hasta válvula, sin capas)
      sh.getRange(1, PLA_COL_CFG, 1, 1).setValues([[PLA_COLS[PLA_COL_CFG - 1]]]).setFontWeight("bold");
      subirVersion_();
    }
  }
  return sh;
}

function plantillas_() {
  const sh = hojaPlantillas_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, PLA_COLS.length).getValues()
    .filter(f => String(f[0]) !== "")
    .map((f, i) => {
      let campos = [];
      try { campos = JSON.parse(String(f[4])); } catch (e) { campos = []; }
      const m = modulo_(f[6]);
      let cfg = {};
      try { cfg = f[7] ? JSON.parse(String(f[7])) : {}; } catch (e) { cfg = {}; }
      return { fila: i + 2, id: String(f[0]), nombre: String(f[1]), version: Number(f[2]) || 1,
               activa: String(f[3]).trim().toUpperCase() === "SI", campos: campos,
               mod_eval: m ? m.id : "fitosanidad", cfg: normCfg_(cfg) };
    });
}

function normCampo_(c) {
  const numero = v => (v === "" || v === undefined || v === null) ? "" : Number(v);
  return {
    clave: String(c.clave || "").trim(), nombre: limpiar_(c.nombre), tipo: String(c.tipo || ""),
    grupo: limpiar_(c.grupo), obligatorio: !!c.obligatorio,
    min: numero(c.min), max: numero(c.max),
    defecto: (c.defecto === undefined || c.defecto === null) ? "" : c.defecto,
    opciones: (Array.isArray(c.opciones) ? c.opciones : []).map(limpiar_).filter(Boolean),
    ayuda: limpiar_(c.ayuda), unidad: limpiar_(c.unidad), recordar: !!c.recordar, activo: c.activo !== false,
    capa: limpiar_(c.capa), contador: !!c.contador,
    formula: c.formula && typeof c.formula === "object"
      ? { op: String(c.formula.op || ""), campos: (Array.isArray(c.formula.campos) ? c.formula.campos : []).map(x => String(x)) }
      : null
  };
}

// Configuración de la cartilla: hasta qué nivel llega el encabezado, fecha editable, semana de cultivo y capas de evaluación.
function normCfg_(c) {
  c = c || {};
  const nivel = ["lote", "turno", "valvula"].indexOf(c.nivel) >= 0 ? c.nivel : "valvula";
  let turno = ["no", "opcional", "si"].indexOf(c.turno) >= 0 ? c.turno : "si";
  if (nivel === "lote") turno = "no";
  if (nivel === "turno" && turno === "no") turno = "si";
  const capas = [];
  (Array.isArray(c.capas) ? c.capas : []).forEach(x => { const t = limpiar_(x); if (t && capas.indexOf(t) < 0) capas.push(t); });
  // Etiquetas para mostrar el contador de una capa con letras (p. ej. Zona 1..5 = A..E); el dato guardado sigue siendo el número
  const etiq = o => { const r = {}; capas.slice(0, 4).forEach(k => { const a = o && Array.isArray(o[k]) ? o[k].slice(0, 30).map(x => limpiar_(x).slice(0, 12)).filter(Boolean) : []; if (a.length) r[k] = a; }); return r; };
  const nums = o => { const r = {}; capas.slice(0, 4).forEach(k => { const n = Math.floor(Number(o && o[k])); if (n >= 1 && n <= 99) r[k] = n; }); return r; };
  return { nivel: nivel, turno: turno, fecha_editable: !!c.fecha_editable, semana_cultivo: !!c.semana_cultivo, capas: capas.slice(0, 4),
           sector: c.sector === "si" ? "si" : "no", plegables: !!c.plegables, limites: nums(c.limites), minimos: nums(c.minimos),
           fotos_max: [0, 1, 3, 5].indexOf(Number(c.fotos_max)) >= 0 ? Number(c.fotos_max) : (c.fotos_max === undefined ? 3 : 0),
           alerta_ceros: !!c.alerta_ceros, etiquetas: etiq(c.etiquetas) };
}

// Fórmulas de los campos calculados (la app hace la misma cuenta en el celular; el servidor la repite para que el dato sea confiable)
function calcFormula_(f, vals) {
  if (!f || OPS_FORMULA.indexOf(f.op) < 0 || !Array.isArray(f.campos) || !f.campos.length) return "";
  const xs = [];
  for (let i = 0; i < f.campos.length; i++) {
    const v = vals[f.campos[i]];
    if (v === "" || v === undefined || v === null) { if (f.op === "suma" || f.op === "presencia") { xs.push(0); continue; } return ""; }
    if (isNaN(Number(v))) return "";
    xs.push(Number(v));
  }
  let r;
  switch (f.op) {
    case "suma": r = xs.reduce((a, b) => a + b, 0); break;
    case "resta": r = xs.slice(1).reduce((a, b) => a - b, xs[0]); break;
    case "producto": r = xs.reduce((a, b) => a * b, 1); break;
    case "promedio": r = xs.reduce((a, b) => a + b, 0) / xs.length; break;
    case "presencia": r = xs.some(x => x > 0) ? 1 : 0; break;
    case "division": if (!xs[1]) return ""; r = xs[0] / xs[1]; break;
    default: if (!xs[1]) return ""; r = xs[0] / xs[1] * 100;     // porcentaje
  }
  return Math.round(r * 100) / 100;
}

function validarPlantilla_(p, previa) {
  const nombre = limpiar_(p.nombre);
  if (!nombre) return { error: "Falta el nombre de la plantilla" };
  const campos = (Array.isArray(p.campos) ? p.campos : []).map(normCampo_);
  if (!campos.length) return { error: "La plantilla debe tener al menos un campo" };
  const cfg = normCfg_(p.cfg);
  const contadores = {};
  const vistas = {};
  for (let i = 0; i < campos.length; i++) {
    const c = campos[i];
    if (!c.nombre) return { error: "Hay un campo sin nombre" };
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(c.clave)) return { error: "Nombre interno no válido en «" + c.nombre + "»" };
    const yaExistia = previa && previa.campos.some(a => a.clave === c.clave);
    if (RESERVADAS.indexOf(c.clave) >= 0 && !yaExistia) return { error: "El nombre interno «" + c.clave + "» está reservado; cambia el nombre del campo" };
    if (vistas[c.clave]) return { error: "Campo repetido: " + c.nombre };
    vistas[c.clave] = 1;
    if (TIPOS.indexOf(c.tipo) < 0) return { error: "Tipo no válido en «" + c.nombre + "»" };
    if (c.tipo === "lista" && c.opciones.length < 2) return { error: "La lista «" + c.nombre + "» necesita al menos 2 opciones" };
    if ((c.min !== "" && isNaN(c.min)) || (c.max !== "" && isNaN(c.max))) return { error: "Mínimo o máximo no válido en «" + c.nombre + "»" };
    if (c.min !== "" && c.max !== "" && c.min > c.max) return { error: "En «" + c.nombre + "» el mínimo es mayor que el máximo" };
    if (c.defecto !== "" && (c.tipo === "conteo" || c.tipo === "entero" || c.tipo === "decimal") && isNaN(Number(c.defecto)))
      return { error: "Valor por defecto no válido en «" + c.nombre + "»" };
    // El tipo de dato se puede cambiar: lo ya guardado no se toca y los registros nuevos usan el tipo nuevo.
    if (cfg.capas.length) {
      if (c.capa && cfg.capas.indexOf(c.capa) < 0) return { error: "«" + c.nombre + "» está en una capa que no existe: " + c.capa };
    } else { c.capa = ""; c.contador = false; }
    if (c.contador) {
      if (!c.capa) return { error: "«" + c.nombre + "»: el contador debe pertenecer a una capa" };
      if (c.tipo !== "conteo" && c.tipo !== "entero") return { error: "«" + c.nombre + "»: el contador de una capa debe ser de tipo conteo o número entero" };
      if (contadores[c.capa]) return { error: "La capa «" + c.capa + "» tiene dos contadores; deja solo uno" };
      contadores[c.capa] = 1;
    }
    if (c.tipo === "calculado") {
      const f = c.formula;
      if (!f || OPS_FORMULA.indexOf(f.op) < 0) return { error: "Elige la operación del campo calculado «" + c.nombre + "»" };
      const dos = f.op === "resta" || f.op === "division" || f.op === "porcentaje";
      if ((dos && f.campos.length !== 2) || (!dos && f.campos.length < (f.op === "presencia" ? 1 : 2))) return { error: "El cálculo de «" + c.nombre + "» necesita " + (dos ? "exactamente 2" : "al menos 2") + " campos" };
      c.obligatorio = false; c.min = ""; c.max = ""; c.defecto = ""; c.recordar = false; c.contador = false;
    } else c.formula = null;
  }
  for (let i = 0; i < campos.length; i++) {
    const c = campos[i];
    if (c.tipo !== "calculado") continue;
    for (let k = 0; k < c.formula.campos.length; k++) {
      const r = campos.find(x => x.clave === c.formula.campos[k]);
      if (!r || r.clave === c.clave) return { error: "El cálculo de «" + c.nombre + "» usa un campo que no existe" };
      const antes = r && r.tipo === "calculado" && campos.indexOf(r) < i;       // un calculado puede usar otro calculado que esté antes en la lista
      if (["conteo", "entero", "decimal"].indexOf(r.tipo) < 0 && !antes) return { error: "El cálculo de «" + c.nombre + "» solo puede usar campos numéricos (" + r.nombre + " no lo es)" };
    }
  }
  if (cfg.capas.length) {
    const prof = cfg.capas[cfg.capas.length - 1];
    if (!campos.some(c => c.activo && c.capa === prof && c.tipo !== "calculado")) return { error: "La última capa («" + prof + "») debe tener al menos un campo para llenar" };
  }
  if (previa) {
    const faltan = previa.campos.filter(a => !campos.some(c => c.clave === a.clave));
    if (faltan.length) return { error: "No se pueden eliminar campos ya guardados (ocúltalos): " + faltan.map(x => x.nombre).join(", ") };
  }
  if (!campos.some(c => c.activo)) return { error: "Debe haber al menos un campo visible" };
  return { nombre: nombre, campos: campos, cfg: cfg };
}

function plantillaGuardar_(p) {
  p = p || {};
  const lista = plantillas_();
  let previa = null;
  if (p.id) {
    previa = lista.find(x => x.id === String(p.id)) || null;
    if (!previa) return fallo_("La plantilla ya no existe");
  }
  const v = validarPlantilla_(p, previa);
  if (v.error) return fallo_(v.error);
  // El módulo no se cambia después de crear la plantilla: los registros ya guardados están en la hoja de ese módulo
  const mo = previa ? modulo_(previa.mod_eval) : modulo_(p.mod_eval);
  if (!mo || mo.fija) return fallo_("Elige el módulo de la plantilla (" + MODULOS.filter(x => !x.fija).map(x => x.nombre).join(", ") + ")");
  if (lista.some(x => (!previa || x.id !== previa.id) && x.nombre.toLowerCase() === v.nombre.toLowerCase()))
    return fallo_("Ya existe una plantilla con ese nombre");

  const sh = hojaPlantillas_();
  const activa = p.activa === false ? "NO" : "SI";
  const json = JSON.stringify(v.campos);
  if (previa) {
    sh.getRange(previa.fila, 1, 1, PLA_COLS.length)
      .setValues([[previa.id, v.nombre, previa.version + 1, activa, json, new Date(), mo.id, JSON.stringify(v.cfg)]]);
    if (previa.nombre !== v.nombre) renombrarHojaCartilla_(previa.id, mo, v.nombre);
    return { ok: true, id: previa.id, plantilla_version: previa.version + 1, version: subirVersion_() };
  }
  const id = Utilities.getUuid();
  asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
  sh.appendRow([id, v.nombre, 1, activa, json, new Date(), mo.id, JSON.stringify(v.cfg)]);
  return { ok: true, id: id, plantilla_version: 1, version: subirVersion_() };
}

// Activar o desactivar una cartilla sin tocar sus campos: los evaluadores dejan de verla, y lo ya registrado se sigue recibiendo.
function plantillaEstado_(id, activa) {
  const p = plantillas_().find(x => x.id === String(id || ""));
  if (!p) return fallo_("La plantilla ya no existe");
  hojaPlantillas_().getRange(p.fila, 4, 1, 1).setValues([[activa === false || activa === "false" ? "NO" : "SI"]]);
  return { ok: true, version: subirVersion_() };
}

/* ============================ CARTILLA "Eval. de Poda" (módulo Calidad) ============================ */

// Se crea una sola vez (la marca queda en las propiedades del script). Si luego la desactivas o la editas, no se vuelve a crear.
// Fecha, cultivo, campaña, sub fundo, módulo, lote y válvula ya vienen del encabezado de la app.
const PODA_NOMBRE = "Eval. de Poda";
const PODA_CAMPOS = [
  ["supervisor", "Supervisor", "texto", "Datos generales"],
  ["podador", "Podador", "texto", "Datos generales"],
  ["n_ramas", "N° de ramas", "entero", "Datos a evaluar"],
  ["n_ramas_menor_6mm", "N° ramas < 6 mm", "entero", "Datos a evaluar"],
  ["n_ramas_mayor_16mm", "N° ramas > 16 mm", "entero", "Datos a evaluar"],
  ["n_ramas_lignificadas", "N° ramas lignificadas", "entero", "Datos a evaluar"],
  ["n_ramas_herbaceas", "N° ramas herbáceas", "entero", "Datos a evaluar"],
  ["n_ramas_cruzadas", "N° ramas cruzadas", "entero", "Datos a evaluar"],
  ["n_ramas_altura_indicada", "N° ramas con altura indicada", "entero", "Datos a evaluar"],
  ["n_ramas_debajo_altura", "N° ramas debajo de altura indicada", "entero", "Datos a evaluar"],
  ["n_ramas_encima_altura", "N° ramas encima de altura indicada", "entero", "Datos a evaluar"],
  ["n_ramas_3_flujos", "N° ramas c/3 flujos", "entero", "Datos a evaluar"],
  ["n_tirasavias", "N° tirasavias", "entero", "Datos a evaluar"],
  ["n_ramas_dano_corte", "N° ramas con daño por corte", "entero", "Datos a evaluar"],
  ["n_ramas_corte_recto", "N° ramas con corte recto", "entero", "Datos a evaluar"],
  ["n_ramas_mal_corte", "N° ramas con mal corte", "entero", "Datos a evaluar"],
  ["categoria", "Categoría", "entero", "Datos a evaluar"],
  ["n_ramas_altura_30_35", "N° ramas con altura de 30 a 35", "entero", "Datos a evaluar"],
  ["n_ramas_altura_menor_30", "N° ramas con altura menor a 30", "entero", "Datos a evaluar"]
];
function sembrarPlantillaPoda_() {
  const pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("SEMILLA_PODA_V11")) return;
  const hay = plantillas_().some(x => x.nombre.toLowerCase() === PODA_NOMBRE.toLowerCase());
  if (!hay) {
    const campos = PODA_CAMPOS.map(c => normCampo_({
      clave: c[0], nombre: c[1], tipo: c[2], grupo: c[3],
      obligatorio: true, min: c[2] === "entero" ? 0 : "", activo: true
    }));
    const sh = hojaPlantillas_();
    asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
    sh.appendRow([Utilities.getUuid(), PODA_NOMBRE, 1, "SI", JSON.stringify(campos), new Date(), "calidad"]);
    subirVersion_();
  }
  pr.setProperty("SEMILLA_PODA_V11", "1");
}

/* ============================ CARTILLA "Eval. Axilas" (módulo Fenología) ============================ */

// Evaluación por capas: Planta > Rama > Brote. Cada brote es una fila; la planta y la rama se repiten en sus filas.
// Se crea una sola vez (la marca queda en las propiedades del script); después se puede editar o desactivar.
const AXILAS_NOMBRE = "Eval. Axilas";
function sembrarPlantillaAxilas_() {
  const pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("SEMILLA_AXILAS_V12")) return;
  if (!plantillas_().some(x => x.nombre.toLowerCase() === AXILAS_NOMBRE.toLowerCase())) {
    const G = "Datos generales";
    const conteo = (clave, nombre, capa, defecto, extra) => Object.assign({ clave: clave, nombre: nombre, tipo: "conteo", grupo: capa || G, capa: capa, obligatorio: true, min: 0, defecto: defecto, activo: true }, extra || {});
    const campos = [
      { clave: "tipo_poda", nombre: "Tipo de poda", tipo: "lista", grupo: G, capa: "", obligatorio: true, opciones: ["Normal", "Adelanta", "Traspaso", "Siembra", "Ensayo", "Otro"], activo: true },
      conteo("num_planta", "N° de planta", "Planta", 1, { min: 1, contador: true }),
      { clave: "categoria_planta", nombre: "Categoría de la planta", tipo: "lista", grupo: "Planta", capa: "Planta", obligatorio: true, opciones: ["Normal", "Pequeña", "Enferma"], activo: true },
      conteo("n_ramas", "N° de rama", "Rama", 1, { min: 1, contador: true }),
      conteo("num_brote", "N° de brote", "Brote", 1, { min: 1, contador: true }),
      conteo("axilas_vegetativo", "Axilas vegetativo", "Brote", 0),
      conteo("axilas_veg_organos", "Axilas veg. órganos", "Brote", 0),
      conteo("axilas_yemas", "Axilas yemas", "Brote", 0),
      conteo("axilas_productivos", "Axilas productivos", "Brote", 0),
      conteo("axilas_falso_cargador", "Axilas falso cargador", "Brote", 0),
      { clave: "total_axilas", nombre: "Total axilas", tipo: "calculado", grupo: "Brote", capa: "Brote", obligatorio: false,
        formula: { op: "suma", campos: ["axilas_vegetativo", "axilas_veg_organos", "axilas_yemas", "axilas_productivos", "axilas_falso_cargador"] }, activo: true }
    ].map(normCampo_);
    const cfg = normCfg_({ nivel: "valvula", turno: "opcional", fecha_editable: true, semana_cultivo: true, capas: ["Planta", "Rama", "Brote"] });
    const sh = hojaPlantillas_();
    asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
    sh.appendRow([Utilities.getUuid(), AXILAS_NOMBRE, 1, "SI", JSON.stringify(campos), new Date(), "fenologia", JSON.stringify(cfg)]);
    subirVersion_();
  }
  pr.setProperty("SEMILLA_AXILAS_V12", "1");
}

/* ============================ CARTILLA "Eval. Trips" (módulo Fitosanidad) ============================ */

// Se evalúa por válvula: Sector (A, B, C, D…) > Parada (mínimo 3 por sector) > Planta (siempre 2 por parada).
// Cada planta es una fila. Los promedios y el % de plantas infestadas se obtienen después sobre estas filas:
//   promedio de X por planta = suma de X / N° de plantas evaluadas (filas) · % plantas infestadas = promedio de «planta_infestada» × 100
const TRIPS_NOMBRE = "Eval. Trips";
function sembrarPlantillaTrips_() {
  const pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("SEMILLA_TRIPS_V14") || pr.getProperty("SEMILLA_PLAGAS_V15")) return;
  if (!plantillas_().some(x => x.nombre.toLowerCase() === TRIPS_NOMBRE.toLowerCase())) {
    const cnt = (clave, nombre, grupo, extra) => Object.assign({ clave: clave, nombre: nombre, tipo: "conteo", grupo: grupo, capa: "Planta", obligatorio: true, min: 0, defecto: 0, activo: true }, extra || {});
    const campos = [
      cnt("num_parada", "N° de parada", "Parada", { capa: "Parada", min: 1, defecto: 1, contador: true }),
      cnt("num_planta", "N° de planta (2 por parada)", "Planta", { min: 1, defecto: 1, contador: true }),
      cnt("trips_ninfas_brotes", "N° ninfas en brotes", "Trips en brotes (6 grupos de brotes por planta)"),
      cnt("trips_adultos_brotes", "N° adultos en brotes", "Trips en brotes (6 grupos de brotes por planta)"),
      cnt("trips_ninfas_flores", "N° ninfas en flores", "Trips en flores (6 racimos por planta)"),
      cnt("trips_adultos_flores", "N° adultos en flores", "Trips en flores (6 racimos por planta)"),
      cnt("trips_brotes_danados", "N° brotes dañados", "Daño"),
      cnt("trips_flores_danadas", "N° flores dañadas", "Daño"),
      { clave: "trips_individuos_total", nombre: "N° individuos totales", tipo: "calculado", grupo: "Resultado de la planta", capa: "Planta", obligatorio: false,
        formula: { op: "suma", campos: ["trips_ninfas_brotes", "trips_adultos_brotes", "trips_ninfas_flores", "trips_adultos_flores"] }, activo: true },
      { clave: "planta_infestada", nombre: "Planta infestada (1 = sí, 0 = no)", tipo: "calculado", grupo: "Resultado de la planta", capa: "Planta", obligatorio: false,
        formula: { op: "presencia", campos: ["trips_ninfas_brotes", "trips_adultos_brotes", "trips_ninfas_flores", "trips_adultos_flores", "trips_brotes_danados", "trips_flores_danadas"] }, activo: true }
    ].map(normCampo_);
    const cfg = normCfg_({ nivel: "valvula", turno: "opcional", sector: "si", capas: ["Parada", "Planta"], limites: { Planta: 2 }, minimos: { Parada: 3 }, fotos_max: 3 });
    const sh = hojaPlantillas_();
    asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
    sh.appendRow([Utilities.getUuid(), TRIPS_NOMBRE, 1, "SI", JSON.stringify(campos), new Date(), "fitosanidad", JSON.stringify(cfg)]);
    subirVersion_();
  }
  pr.setProperty("SEMILLA_TRIPS_V14", "1");
}

/* ============================ CARTILLA ÚNICA "Evaluación fitosanitaria - Plagas" ============================ */

// Una sola cartilla para todo lo que se evalúa en la parada: Sector > Parada (mín. 3) > Planta (2 por parada).
// Cada variable es un bloque plegable. Lo calculado (totales, planta infestada) sale solo.
//   s = sección · k = clave · n = nombre · it = [sufijo, nombre, (tipo)] · tot = [sufijo, nombre, [sufijos que suma]] · inf = lleva «planta infestada»
const PLAGAS_NOMBRE = "Evaluación fitosanitaria - Plagas";
const PLG_SPEC = [
  { s: "1. Insectos picadores chupadores", k: "pulgones", n: "Pulgones", inf: 1, it: [["ind", "N° individuos"], ["brotes_inf", "N° brotes infestados"]] },
  { s: "1. Insectos picadores chupadores", k: "mosca_blanca", n: "Mosca blanca", inf: 1, it: [["adultos", "N° adultos"], ["ninfas", "N° ninfas"], ["brotes_inf", "N° brotes infestados"]], tot: ["total", "N° individuos totales (adultos + ninfas)", ["adultos", "ninfas"]] },
  { s: "1. Insectos picadores chupadores", k: "cigarrita", n: "Cigarrita verde", inf: 1, it: [["ind", "N° individuos"], ["brotes_inf", "N° brotes infestados"]] },
  { s: "1. Insectos picadores chupadores", k: "membracidos", n: "Membrácidos", inf: 1, it: [["ind", "N° individuos"], ["brotes_inf", "N° brotes infestados"]] },
  { s: "1. Insectos picadores chupadores", k: "trips", n: "Trips tabaci", inf: 1,
    it: [["ninfas_brotes", "N° ninfas en brotes"], ["adultos_brotes", "N° adultos en brotes"], ["ninfas_flores", "N° ninfas en flores"], ["adultos_flores", "N° adultos en flores"], ["brotes_dan", "N° brotes dañados"], ["flores_dan", "N° flores dañadas"]],
    tot: ["total", "N° individuos totales (ninfas + adultos, brotes y flores)", ["ninfas_brotes", "adultos_brotes", "ninfas_flores", "adultos_flores"]] },
  { s: "2. Lepidópteros", k: "heliothis", n: "Heliothis virescens", inf: 1, lep: 1 },
  { s: "2. Lepidópteros", k: "spodoptera", n: "Spodoptera frugiperda", inf: 1, lep: 1 },
  { s: "2. Lepidópteros", k: "argyrotaenia", n: "Argyrotaenia sp", inf: 1, lep: 1 },
  { s: "2. Lepidópteros", k: "medidor", n: "Gusano medidor", inf: 1, lep: 1 },
  { s: "2. Lepidópteros", k: "complejo_lepi", n: "Complejo de lepidópteros", it: [], tot: ["larvas_tot", "N° larvas totales (Heliothis + Spodoptera + Argyrotaenia + Gusano medidor)", ["@heliothis_larvas_tot", "@spodoptera_larvas_tot", "@argyrotaenia_larvas_tot", "@medidor_larvas_tot"]] },
  { s: "3. Ácaros", k: "acaro_blanco", n: "Ácaro blanco", inf: 1, it: [["ind", "N° individuos"], ["hojas_dan", "N° hojas maduras dañadas"]] },
  { s: "3. Ácaros", k: "aranita_roja", n: "Arañita roja", inf: 1, it: [["ind", "N° individuos"], ["hojas_dan", "N° hojas maduras dañadas"]] },
  { s: "3. Ácaros", k: "acaros_otros", n: "Otros ácaros", inf: 1, it: [["ind", "N° individuos"], ["dan", "N° dañados"]] },
  { s: "4. Benéficos", k: "abejas", n: "Abejas", it: [["ind", "N° individuos"]] },
  { s: "4. Benéficos", k: "chrysoperla", n: "Chrysoperla sp", it: [["ind", "N° individuos"]] },
  { s: "4. Benéficos", k: "coccinelidos", n: "Coccinélidos", it: [["ind", "N° individuos"]] },
  { s: "4. Benéficos", k: "cryptolaemus", n: "Cryptolaemus sp", it: [["ind", "N° individuos"]] },
  { s: "4. Benéficos", k: "aranas", n: "Arañas", it: [["ind", "N° individuos"]] },
  { s: "4. Benéficos", k: "benef_otros", n: "Otros benéficos", it: [["ind", "N° individuos"]] },
  { s: "5. Enfermedades", k: "botrytis", n: "Botrytis cinerea", inf: 1, it: [["flores_inf", "N° flores infestadas"], ["bayas_inf", "N° bayas infestadas"]] },
  { s: "5. Enfermedades", k: "fumagina", n: "Fumagina", inf: 1, it: [["brotes_fum", "N° brotes con fumagina"]] },
  { s: "5. Enfermedades", k: "enf_otros", n: "Otras enfermedades", inf: 1, it: [["inf", "N° infectados"]] },
  { s: "6. Malezas", k: "malezas", n: "Malezas", it: [["cobertura", "% de cobertura por m²", "decimal"]] }
];
function plagasCampos_() {
  const L = [{ clave: "num_parada", nombre: "N° de parada", tipo: "conteo", grupo: "Parada", capa: "Parada", obligatorio: true, min: 1, defecto: 1, contador: true, activo: true },
             { clave: "num_planta", nombre: "N° de planta (2 por parada)", tipo: "conteo", grupo: "Planta", capa: "Planta", obligatorio: true, min: 1, defecto: 1, contador: true, activo: true }];
  PLG_SPEC.forEach(v => {
    const grupo = v.s.replace(/^\d+\.\s*/, "") + " › " + v.n;
    let it = v.it || [], tot = v.tot, ks = [];
    if (v.lep) {
      it = [["posturas", "N° posturas"], ["larvas_peq", "N° larvas pequeñas"], ["larvas_gra", "N° larvas grandes"], ["brotes_dan", "N° brotes dañados"], ["flores_dan", "N° flores dañadas"], ["bayas_dan", "N° bayas dañadas"]];
      tot = ["larvas_tot", "N° larvas totales (pequeñas + grandes)", ["larvas_peq", "larvas_gra"]];
    }
    it.forEach(x => {
      const dec = x[2] === "decimal";
      L.push({ clave: v.k + "_" + x[0], nombre: x[1], tipo: dec ? "decimal" : "conteo", grupo: grupo, capa: "Planta", obligatorio: true, min: 0, max: dec ? 100 : "", defecto: 0, unidad: dec ? "%" : "", activo: true });
      ks.push(v.k + "_" + x[0]);
    });
    if (tot) L.push({ clave: v.k + "_" + tot[0], nombre: tot[1], tipo: "calculado", grupo: grupo, capa: "Planta", obligatorio: false,
                      formula: { op: "suma", campos: tot[2].map(z => z.charAt(0) === "@" ? z.slice(1) : v.k + "_" + z) }, activo: true });
    if (v.inf) L.push({ clave: v.k + "_infestada", nombre: "Planta infestada (1 = sí, 0 = no)", tipo: "calculado", grupo: grupo, capa: "Planta", obligatorio: false,
                        formula: { op: "presencia", campos: ks.slice() }, activo: true });
  });
  return L.map(normCampo_);
}
// Une todo en una sola cartilla: reemplaza la definición de «Evaluación fitosanitaria - Plagas» (sus campos anteriores quedan ocultos, no se pierde nada)
// y deja inactiva la «Eval. Trips» de la versión 14 (sus datos se conservan en su hoja).
function sembrarPlantillaPlagas_() {
  const pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("SEMILLA_PLAGAS_V15")) return;
  const lista = plantillas_();
  const sh = hojaPlantillas_();
  const nuevos = plagasCampos_();
  const cfg = normCfg_({ nivel: "valvula", turno: "opcional", sector: "si", capas: ["Parada", "Planta"], limites: { Planta: 2 }, minimos: { Parada: 3 }, fotos_max: 3, plegables: true });
  const previa = lista.find(x => x.nombre.toLowerCase() === PLAGAS_NOMBRE.toLowerCase());
  if (previa) {
    const ocultos = previa.campos.filter(a => !nuevos.some(c => c.clave === a.clave)).map(a => Object.assign({}, a, { activo: false, capa: "", contador: false, obligatorio: false }));
    sh.getRange(previa.fila, 1, 1, PLA_COLS.length).setValues([[previa.id, previa.nombre, previa.version + 1, "SI", JSON.stringify(nuevos.concat(ocultos)), new Date(), previa.mod_eval, JSON.stringify(cfg)]]);
  } else {
    asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
    sh.appendRow([Utilities.getUuid(), PLAGAS_NOMBRE, 1, "SI", JSON.stringify(nuevos), new Date(), "fitosanidad", JSON.stringify(cfg)]);
  }
  const trips = lista.find(x => x.nombre.toLowerCase() === TRIPS_NOMBRE.toLowerCase());
  if (trips) sh.getRange(trips.fila, 4).setValue("NO");
  pr.setProperty("SEMILLA_PLAGAS_V15", "1");
  subirVersion_();
}

/* ============================ CACHÉ (para que 80 celulares no lean las hojas una y otra vez) ============================ */

// Guarda en la memoria de Google el resultado de leer una hoja. La clave incluye la versión de la configuración:
// cualquier cambio hecho desde la app sube la versión y la copia vieja deja de usarse sola.
// Si editas las hojas a mano, usa el menú Evaluaciones > Forzar actualización (o espera unos minutos).
const CACHE_SEG = 600;
function cacheJson_(clave, fn) {
  const cache = CacheService.getScriptCache();
  const k = clave + ":" + versionCfg_();
  try {
    const n = cache.get(k + ":n");
    if (n !== null && n !== undefined) {
      let txt = "", ok = true;
      for (let i = 0; i < Number(n); i++) {
        const p = cache.get(k + ":" + i);
        if (p === null || p === undefined) { ok = false; break; }
        txt += p;
      }
      if (ok) return JSON.parse(txt);
    }
  } catch (e) {}
  const v = fn();
  try {
    const txt = JSON.stringify(v), TAM = 30000, partes = Math.ceil(txt.length / TAM) || 1;
    if (partes <= 40) {
      for (let i = 0; i < partes; i++) cache.put(k + ":" + i, txt.substr(i * TAM, TAM), CACHE_SEG);
      cache.put(k + ":n", String(partes), CACHE_SEG);
    }
  } catch (e) {}
  return v;
}
function plantillasCache_() { return cacheJson_("pl", plantillas_); }
function maestraCache_()    { return cacheJson_("ma", maestra_); }
function fundosCache_()     { return cacheJson_("fu", fundos_); }
function areasCache_()      { return cacheJson_("ar", areas_); }
function placasCache_()     { return cacheJson_("pc", () => placas_()); }
// Usuarios sin la clave cifrada: solo para reconocer quién envía (el login sigue leyendo la hoja)
function usuariosAuth_() {
  return cacheJson_("ua", () => usuarios_().map(u => { const c = Object.assign({}, u); delete c.salt; delete c.hash; return c; }));
}

/* ============================ HOJA DE RECEPCIÓN ============================ */

// Los envíos de evaluaciones caen primero en la hoja «Recepcion» (rápido, sin leer las hojas grandes) y un proceso
// los pasa por lotes a la hoja de cada cartilla. Las reservas de combustible siguen guardándose al instante.
const REC_COLS = ["id", "recibido", "usuario", "plantilla_id", "modulo", "json"];
const REC_MAX_POR_CORRIDA = 1500;
const REC_ESPERA_MS = 90000;

function recepcionActiva_() { return PropertiesService.getScriptProperties().getProperty("RECEPCION") !== "NO"; }

function hojaRecepcion_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_REC);
  if (!sh) {
    sh = ss.insertSheet(HOJA_REC);
    asegurarTamano_(sh, 2, REC_COLS.length);
    sh.getRange(1, 1, 1, REC_COLS.length).setValues([REC_COLS]).setFontWeight("bold");
    sh.setFrozenRows(1);
    sh.getRange("A:A").setNumberFormat("@");
  }
  return sh;
}

function recepcionAgregar_(regs, us, modId) {
  const sh = hojaRecepcion_();
  const ultima = sh.getLastRow();
  const ya = new Set();
  if (ultima > 1) sh.getRange(2, 1, ultima - 1, 1).getValues().forEach(f => ya.add(String(f[0])));
  const ids = [], filas = [];
  const ahora = new Date().toISOString();
  const quien = { usuario: us.usuario, rol: us.rol, subfundos: us.subfundos || [], plantillas: us.plantillas || [] };
  regs.forEach(r => {
    ids.push(r.id);                         // se confirma siempre (si ya está pendiente o ya se procesó, se descarta al procesar)
    if (ya.has(String(r.id))) return;
    ya.add(String(r.id));
    filas.push([String(r.id), ahora, us.usuario, String(r.plantilla_id || ""), modId, JSON.stringify({ r: r, us: quien })]);
  });
  if (filas.length) {
    const desde = ultima + 1;
    asegurarTamano_(sh, desde + filas.length - 1, REC_COLS.length);
    sh.getRange(desde, 1, filas.length, REC_COLS.length).setValues(filas);
  }
  return { ids: ids, nuevos: filas.length };
}

function recepcionEstado_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_REC);
  if (!sh) return { n: 0, masVieja: 0 };
  const ultima = sh.getLastRow();
  if (ultima < 2) return { n: 0, masVieja: 0 };
  const t = Date.parse(String(sh.getRange(2, 2, 1, 1).getValues()[0][0]));
  return { n: ultima - 1, masVieja: isNaN(t) ? 0 : t };
}

// Pasa lo recibido a las hojas de cada cartilla. Debe llamarse con el candado tomado.
function procesarRecepcion_(max) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_REC);
  if (!sh) return { procesados: 0, pendientes: 0 };
  const ultima = sh.getLastRow();
  if (ultima < 2) return { procesados: 0, pendientes: 0 };
  const n = Math.min(ultima - 1, max || REC_MAX_POR_CORRIDA);
  const filas = sh.getRange(2, 1, n, REC_COLS.length).getValues();
  const pls = {};
  plantillasCache_().forEach(p => pls[p.id] = p);
  const grupos = {}, ilegibles = [];
  filas.forEach((f, i) => {
    let o = null;
    try { o = JSON.parse(String(f[5])); } catch (e) { o = null; }
    if (!o || !o.r) { ilegibles.push(f); return; }
    const pid = String(o.r.plantilla_id || "");
    const p = pls[pid] || null;
    const m = modulo_(p ? p.mod_eval : o.r.mod_eval) || MODULOS[0];
    const k = p ? "p:" + p.id : "m:" + m.id;
    const g = (grupos[k] = grupos[k] || { mod: m, p: p, regs: [], filas: [] });
    const r = o.r;
    r._us = o.us; r._recibido = String(f[1]);
    g.regs.push(r); g.filas.push(f);
  });
  const fallidas = [];
  let procesados = 0;
  Object.keys(grupos).forEach(k => {
    const g = grupos[k];
    try {
      const hoja = g.p ? hojaCartilla_(g.p, g.mod) : hojaRegistros_(g.mod);
      const us0 = g.regs[0]._us;
      syncHoja_(hoja, g.regs, us0, g.mod, g.p ? g.p.campos.map(c => c.clave) : [], g.p ? g.p.campos : []);
      procesados += g.regs.length;
    } catch (e) {
      g.filas.forEach(f => fallidas.push(f));
    }
  });
  if (ilegibles.length) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let eh = ss.getSheetByName("Recepcion_errores");
    if (!eh) { eh = ss.insertSheet("Recepcion_errores"); asegurarTamano_(eh, 2, REC_COLS.length); eh.getRange(1, 1, 1, REC_COLS.length).setValues([REC_COLS]); }
    const d = eh.getLastRow() + 1;
    asegurarTamano_(eh, d + ilegibles.length - 1, REC_COLS.length);
    eh.getRange(d, 1, ilegibles.length, REC_COLS.length).setValues(ilegibles);
  }
  const resto = ultima - 1 > n ? sh.getRange(n + 2, 1, ultima - 1 - n, REC_COLS.length).getValues() : [];
  const quedan = fallidas.concat(resto);
  sh.getRange(2, 1, ultima - 1, REC_COLS.length).clearContent();
  if (quedan.length) sh.getRange(2, 1, quedan.length, REC_COLS.length).setValues(quedan);
  return { procesados: procesados, pendientes: quedan.length };
}

// Para el activador de tiempo (cada minuto): Apps Script > Activadores > Añadir > procesarRecepcionAuto
function procesarRecepcionAuto() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try { _VAR = null; procesarRecepcion_(); } finally { lock.releaseLock(); }
}
function procesarRecepcionAhora() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let r;
  try { _VAR = null; r = procesarRecepcion_(); } finally { lock.releaseLock(); }
  SpreadsheetApp.getUi().alert("Procesados: " + r.procesados + ". Pendientes en recepción: " + r.pendientes + ".");
}

/* ============================ CONFIGURACIÓN PARA LOS CELULARES ============================ */

// El administrador recibe todo. El evaluador recibe solo las válvulas ACTIVAS de los sub fundos
// que se le asignaron y solo las plantillas activas que se le asignaron.
function configObtener_(d, us) {
  cerrarCampanasVencidas_(false);
  sembrarPlantillaPoda_();
  sembrarPlantillaAxilas_();
  sembrarPlantillaPlagas_();
  sembrarPlantillaRaiz_();
  const v = versionCfg_();
  if (Number(d.version) === v) return { ok: true, cambio: false, version: v };
  let maestra = maestraCache_();
  let pl = plantillasCache_().concat([PLA_COMBUSTIBLE], PLA_ACUERDOS, PLA_PTTO).map(p => ({ id: p.id, nombre: p.nombre, version: p.version, activa: p.activa, campos: p.campos, mod_eval: p.mod_eval, fija: !!p.fija, cfg: p.cfg || normCfg_({}) }));
  let umb = [], fun = [], vars = [], plc = [], are = [];
  if (us.rol === "admin") {
    umb = umbrales_();
    fun = fundos_();
    vars = variedades_();
    plc = placas_();
    are = areas_();
  } else {
    if (us.plantillas.indexOf(COMB_ID) >= 0) {       // Soporte necesita las placas, las áreas y los sub fundos con centro de costo
      plc = placasCache_().filter(x => x.estado === "ACTIVO");
      are = areasCache_().filter(x => x.estado === "ACTIVO");
      fun = fundosCache_().filter(x => x.estado === "ACTIVO" && x.centro_costo).map(x => ({ sede: x.sede, fundo: x.fundo, sub_fundo: x.sub_fundo, centro_costo: x.centro_costo, id: x.id }));
    }
    maestra = maestra.filter(x => x.estado === "ACTIVO" && us.subfundos.indexOf(x.sub_fundo) >= 0);
    pl = pl.filter(p => p.activa && us.plantillas.indexOf(p.id) >= 0).map(p => {
      p = Object.assign({}, p);
      p.campos = p.campos.filter(c => c.activo !== false);
      return p;
    });
  }
  return { ok: true, cambio: true, version: v, maestra: maestra, plantillas: pl, umbrales: umb, fundos: fun, variedades: vars, placas: plc, areas: are };
}

// Supervisor: solo supervisión, descarga y mapa, y solo de sus módulos.
function accionSup_(d, us) {
  switch (d.accion) {
    case "supervision": return supervision_(d, us);
    case "exportar":    return exportar_(d, us);
    case "ruta":        return ruta_(d, us);
  }
  return fallo_("No tienes permiso para esta acción");
}

function accionAdmin_(d, admin) {
  switch (d.accion) {
    case "usuario_listar":
      return { ok: true, usuarios: usuarios_().map(x => ({
        dni: x.dni, nombre: x.nombre, rol: x.rol, usuario: x.usuario, estatus: x.estatus,
        subfundos: x.subfundos, plantillas: x.plantillas })) };

    case "usuario_guardar":
      return usuarioGuardar_(d.usuario_datos || {}, admin);

    case "usuario_estado": {
      const u = usuarios_().find(x => x.usuario === String(d.usuario || "").toLowerCase());
      if (!u) return fallo_("Usuario no encontrado");
      const st = canon_(d.estatus, ESTATUS);
      if (!st) return fallo_("Estatus no válido (usa ACTIVO o CERRADO)");
      if (u.usuario === admin.usuario && st !== "ACTIVO") return fallo_("No puedes cerrar tu propia cuenta");
      hojaUsuarios_().getRange(u.fila, 7).setValue(st);
      return { ok: true, version: subirVersion_() };
    }

    case "ptto_cargar":       return pttoCargar_(d, admin);
    case "maestra_guardar":   return maestraGuardar_(d.fila);
    case "maestra_importar":  return maestraImportar_(d.filas);
    case "lote_estado":       return loteEstado_(d);
    case "plantilla_guardar": return plantillaGuardar_(d.plantilla);
    case "plantilla_estado":  return plantillaEstado_(d.id, d.activa);
    case "umbral_guardar":    return umbralGuardar_(d.umbral);
    case "umbral_importar":   return umbralImportar_(d.filas);
    case "umbral_eliminar":   return umbralEliminar_(d.id);
    case "area_guardar":      return areaGuardar_(d.fila);
    case "area_eliminar":     return areaEliminar_(d.id);
    case "fundo_guardar":     return fundoGuardar_(d.fila);
    case "fundo_eliminar":    return fundoEliminar_(d.id);
    case "variedad_guardar":  return variedadGuardar_(d.fila);
    case "variedad_eliminar": return variedadEliminar_(d.id);
    case "placa_guardar":     return placaGuardar_(d.fila);
    case "placa_eliminar":    return placaEliminar_(d.id);
    case "supervision":       return supervision_(d);
    case "exportar":          return exportar_(d);
    case "ruta":              return ruta_(d);
  }
  return fallo_("acción desconocida");
}

/* ============================ REGISTROS ============================ */

// Hoja de registros de un módulo de evaluación. La hoja "Registros" de la versión 5 pasa a ser la de Fitosanidad.
function hojaRegistros_(mod) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(mod.hoja);
  if (sh) return sh;
  const vieja = ss.getSheetByName(HOJA_VIEJA);
  if (vieja && mod.id === "fitosanidad") { vieja.setName(mod.hoja); return vieja; }
  const base = mod.base || BASE;
  sh = ss.insertSheet(mod.hoja);
  asegurarTamano_(sh, 2, base.length);   // una hoja nueva trae 26 columnas y aquí hay más
  sh.getRange(1, 1, 1, base.length).setValues([base]).setFontWeight("bold");
  sh.setFrozenRows(1);
  // Texto en id/fecha/hora y en campaña…etapa (o placa/conductor): así "01" o "1-2" no se convierten en número o fecha
  (mod.texto || ["A:C", "H:S"]).forEach(r => sh.getRange(r).setNumberFormat("@"));
  return sh;
}

// Una hoja por cartilla: "<Módulo> - <nombre de la cartilla>". La hoja se recuerda por el id de la cartilla,
// así que renombrar la cartilla desde la app renombra su hoja (no la renombres a mano).
function nombreHojaCartilla_(mod, nombre) {
  return (mod.nombre + " - " + nombre).replace(/[\[\]*?:\/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}
function nombreHojaLibre_(ss, base, propia) {
  let n = base, k = 2;
  while (ss.getSheetByName(n) && ss.getSheetByName(n) !== propia) { n = base.slice(0, 94) + " (" + k + ")"; k++; }
  return n;
}
function hojaCartilla_(p, mod) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const guardada = props.getProperty("hoja_" + p.id);
  if (guardada) { const sh0 = ss.getSheetByName(guardada); if (sh0) return sh0; }
  const nombre = nombreHojaLibre_(ss, nombreHojaCartilla_(mod, p.nombre), null);
  // Si el módulo tenía una sola hoja de la versión 8 y solo hay una cartilla, esa hoja pasa a ser la de la cartilla
  let vieja = ss.getSheetByName(mod.hoja);
  if (!vieja && mod.id === "fitosanidad") vieja = ss.getSheetByName(HOJA_VIEJA);
  if (vieja && plantillas_().filter(x => x.mod_eval === mod.id).length === 1) {
    vieja.setName(nombre);
    props.setProperty("hoja_" + p.id, nombre);
    return vieja;
  }
  const sh = ss.insertSheet(nombre);
  asegurarTamano_(sh, 2, BASE.length);
  sh.getRange(1, 1, 1, BASE.length).setValues([BASE]).setFontWeight("bold");
  sh.setFrozenRows(1);
  ["A:C", "H:S"].forEach(r => sh.getRange(r).setNumberFormat("@"));
  props.setProperty("hoja_" + p.id, nombre);
  return sh;
}
function renombrarHojaCartilla_(id, mod, nombreNuevo) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const guardada = props.getProperty("hoja_" + id);
  const sh = guardada ? ss.getSheetByName(guardada) : null;
  if (!sh) return;
  const n = nombreHojaLibre_(ss, nombreHojaCartilla_(mod, nombreNuevo), sh);
  if (n !== guardada) { sh.setName(n); props.setProperty("hoja_" + id, n); }
}

// Hoja donde está (o estaría) una cartilla, sin crearla.
function hojaExistente_(p, mod) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (p && !mod.fija) {
    const g = PropertiesService.getScriptProperties().getProperty("hoja_" + p.id);
    const sh0 = g ? ss.getSheetByName(g) : null;
    if (sh0) return sh0;
  }
  let sh = ss.getSheetByName(mod.hoja);
  if (!sh && mod.id === "fitosanidad") sh = ss.getSheetByName(HOJA_VIEJA);
  return sh || null;
}

// Agrega a una hoja las columnas que le falten y devuelve los encabezados actuales.
function asegurarColumnas_(sh, cols) {
  let cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const nuevas = cols.filter(c => cab.indexOf(c) === -1);
  if (nuevas.length) {
    asegurarTamano_(sh, 2, cab.length + nuevas.length);
    sh.getRange(1, cab.length + 1, 1, nuevas.length).setValues([nuevas]).setFontWeight("bold");
    cab = cab.concat(nuevas);
  }
  return cab;
}

// Anula registros ya enviados: la fila NO se borra, queda marcada como ANULADO con quién, cuándo y por qué.
// Un evaluador solo puede anular los suyos; el administrador, cualquiera.
function anular_(lista, us) {
  const pls = {};
  plantillas_().forEach(p => pls[p.id] = p);
  const hechas = [], rechazadas = [];
  const ahora = new Date();
  (Array.isArray(lista) ? lista : []).forEach(a => {
    const id = String(a.id || "");
    if (!id) return;
    const pid = String(a.plantilla_id || "");
    const p = pid === COMB_ID ? PLA_COMBUSTIBLE : (pls[pid] || null);
    const m = modulo_(p ? p.mod_eval : a.mod_eval) || MODULOS[0];
    const sh = hojaExistente_(p && !m.fija ? p : null, m);
    if (!sh || sh.getLastRow() < 2) { hechas.push(id); return; }          // no existe en el servidor: nada que anular
    const n = sh.getLastRow();
    const ids = sh.getRange(2, 1, n - 1, 1).getValues();
    let fila = 0;
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { fila = i + 2; break; }
    if (!fila) { hechas.push(id); return; }
    const cab = asegurarColumnas_(sh, (m.base || BASE));
    const col = c => cab.indexOf(c) + 1;
    const dueno = String(sh.getRange(fila, col("usuario"), 1, 1).getValues()[0][0]).trim().toLowerCase();
    if (us.rol !== "admin" && dueno !== us.usuario) { rechazadas.push({ id: id, motivo: "Solo puedes anular tus propios registros" }); return; }
    if (String(sh.getRange(fila, col("estado_registro"), 1, 1).getValues()[0][0]) === "ANULADO") { hechas.push(id); return; }
    sh.getRange(fila, col("estado_registro")).setValue("ANULADO");
    sh.getRange(fila, col("anulado_por")).setValue(us.usuario);
    sh.getRange(fila, col("anulado_en")).setValue(ahora);
    sh.getRange(fila, col("motivo_anulacion")).setValue(limpiar_(a.motivo).slice(0, 200));
    hechas.push(id);
  });
  return { anuladas: hechas, anul_rechazadas: rechazadas };
}

// Cada registro va a la hoja de su cartilla (el servidor decide, no el celular).
function sync_(d, us) {
  if (Array.isArray(d.anulaciones) && d.anulaciones.length) procesarRecepcion_();     // lo recién enviado debe estar en su hoja para poder anularlo
  const an = anular_(d.anulaciones, us);       // primero las anulaciones: así una corrección puede reemplazar a su original
  const regs = Array.isArray(d.registros) ? d.registros : [];
  const pls = {};
  plantillasCache_().forEach(p => pls[p.id] = p);
  const grupos = {};
  regs.forEach(r => {
    const pid = String(r.plantilla_id || "");
    const p = pid === COMB_ID ? PLA_COMBUSTIBLE : (pls[pid] || null);
    const m = modulo_(p ? p.mod_eval : r.mod_eval) || MODULOS[0];
    const propia = p && !m.fija ? p : null;
    const k = propia ? "p:" + propia.id : "m:" + m.id;
    (grupos[k] = grupos[k] || { mod: m, p: propia, regs: [] }).regs.push(r);
  });
  const ids = [], rechazados = [];
  let nuevos = 0;
  const usarRec = recepcionActiva_();
  Object.keys(grupos).forEach(k => {
    const gr = grupos[k];
    let g;
    if (usarRec && gr.mod.id !== "soporte") {
      g = recepcionAgregar_(gr.regs, us, gr.mod.id);              // evaluaciones: a la hoja de recepción
      g.rechazados = [];
    } else {                                                       // reservas de combustible: se validan y guardan al instante
      const sh = gr.p ? hojaCartilla_(gr.p, gr.mod) : hojaRegistros_(gr.mod);
      g = syncHoja_(sh, gr.regs, us, gr.mod, gr.p ? gr.p.campos.map(c => c.clave) : [], gr.p ? gr.p.campos : []);
    }
    g.ids.forEach(x => ids.push(x));
    g.rechazados.forEach(x => rechazados.push(x));
    nuevos += g.nuevos;
  });
  if (usarRec) {                                  // si el activador de tiempo no corre, el siguiente envío vacía la recepción
    const e = recepcionEstado_();
    if (e.n && Date.now() - e.masVieja > REC_ESPERA_MS) procesarRecepcion_();
  }
  // Token renovado: mientras el celular envíe datos, la sesión no vence
  return { ok: true, ids: ids, nuevos: nuevos, rechazados: rechazados, anuladas: an.anuladas, anul_rechazadas: an.anul_rechazadas, token: crearToken_(us.usuario, us.rol) };
}

function syncHoja_(sh, regs, us0, mod, claves, campos) {
  const base = (mod && mod.base) || BASE;
  // IDs ya recibidos (para no duplicar si la app reintenta)
  const ultima = sh.getLastRow();
  const existentes = new Set();
  if (ultima > 1) {
    sh.getRange(2, 1, ultima - 1, 1).getValues().forEach(f => existentes.add(String(f[0])));
  }

  // Encabezados actuales; se agregan las columnas base que falten y los campos nuevos de la plantilla
  let cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const nuevas = [];
  base.forEach(c => { if (cab.indexOf(c) === -1 && nuevas.indexOf(c) === -1) nuevas.push(c); });
  (claves || []).forEach(c => { if (cab.indexOf(c) === -1 && nuevas.indexOf(c) === -1) nuevas.push(c); });   // los campos de la cartilla, en su orden
  regs.forEach(r => Object.keys(r.valores || r.conteos || {}).forEach(p => {
    if (cab.indexOf(p) === -1 && nuevas.indexOf(p) === -1) nuevas.push(p);
  }));
  if (nuevas.length) {
    asegurarTamano_(sh, 2, cab.length + nuevas.length);
    sh.getRange(1, cab.length + 1, 1, nuevas.length).setValues([nuevas]).setFontWeight("bold");
    cab = cab.concat(nuevas);
  }

  const ahora = new Date();
  // Ventana de campaña por lote (inicio más temprano y cierre más tardío de sus válvulas), para marcar evaluaciones fuera de fecha
  const ventana = {};
  if (!(mod && mod.id === "soporte") && regs.length) {
    maestraCache_().forEach(x => {
      const k = claveLote_(x), w = ventana[k] = ventana[k] || { ini: "", cie: "" };
      if (x.inicio_campana && (!w.ini || x.inicio_campana < w.ini)) w.ini = x.inicio_campana;
      if (x.cierre_campana && x.cierre_campana > w.cie) w.cie = x.cierre_campana;
    });
  }
  const alertaCampana_ = r => {
    const w = ventana[claveLote_(r)];
    if (!w || !r.fecha) return "";
    if (w.ini && String(r.fecha) < w.ini) return "ANTES DE INICIO";
    if (w.cie && String(r.fecha) > w.cie) return "DESPUES DE CIERRE";
    return "";
  };
  const calculados = (campos || []).filter(c => c.tipo === "calculado" && c.formula);
  const filas = [];
  const ids = [];
  const rechazados = [];
  // Reservas ya registradas (placa + fecha de abastecimiento), solo para el módulo Soporte
  const reservadas = new Set();
  if (mod && mod.id === "soporte" && ultima > 1) {
    const ip = cab.indexOf("placa"), ifa = cab.indexOf("fecha_abastecimiento"), ier = cab.indexOf("estado_registro");
    if (ip >= 0 && ifa >= 0) {
      const tz = Session.getScriptTimeZone();
      const fx = v => v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v);
      sh.getRange(2, 1, ultima - 1, cab.length).getValues().forEach(f => { if (ier < 0 || String(f[ier]) !== "ANULADO") reservadas.add(normPlaca_(f[ip]) + "|" + fx(f[ifa])); });
    }
  }
  regs.forEach(r => {
    const us = r._us || us0;                     // si viene de la recepción, se usan los permisos del evaluador que envió
    ids.push(r.id);                              // se confirma siempre, aunque ya existiera
    if (existentes.has(String(r.id))) return;
    existentes.add(String(r.id));
    if (mod && mod.id === "soporte") {              // reserva de combustible: columnas propias
      const nm = x => (x === undefined || x === null || x === "" || isNaN(Number(x))) ? (x === undefined ? "" : x) : Number(x);
      // La fecha de abastecimiento no puede ser anterior a la fecha de registro
      const ISO = /^\d{4}-\d{2}-\d{2}$/;
      if (ISO.test(String(r.fecha || "")) && ISO.test(String(r.fecha_abastecimiento || "")) && String(r.fecha_abastecimiento) < String(r.fecha)) {
        existentes.delete(String(r.id));
        ids.pop();
        rechazados.push({ id: r.id, motivo: "La fecha de abastecimiento (" + r.fecha_abastecimiento + ") no puede ser anterior a la fecha de registro (" + r.fecha + ")" });
        return;
      }
      // Una misma placa no puede tener dos reservas el mismo día (sin importar quién la registre ni desde qué celular)
      const clave = normPlaca_(r.placa) + "|" + String(r.fecha_abastecimiento || "");
      if (reservadas.has(clave)) {
        existentes.delete(String(r.id));
        ids.pop();                                  // no se confirma como guardada
        rechazados.push({ id: r.id, motivo: "La placa " + r.placa + " ya tiene una reserva para el " + r.fecha_abastecimiento });
        return;
      }
      reservadas.add(clave);
      const v = {
        id: r.id, fecha_registro: r.fecha, hora: r.hora, usuario: r.usuario || "", registrado_por: r.evaluador || "",
        placa: r.placa || "", conductor: r.conductor || "", tipo_unidad: r.tipo_unidad || "",
        sub_fundo: r.sub_fundo || "", area: r.area || "", centro_costo: r.centro_costo || "", tipo_combustible: r.tipo_combustible || "", cod_sap: r.cod_sap || "",
        km: nm(r.km),
        fecha_abastecimiento: r.fecha_abastecimiento || "", galones: nm(r.galones), observaciones: r.obs || "",
        latitud: r.lat === undefined ? "" : r.lat, longitud: r.lon === undefined ? "" : r.lon, precision_m: r.prec === undefined ? "" : r.prec, corrige_a: r.corrige_a || "",
        alerta_permiso: (us.rol === "admin" || us.plantillas.indexOf(COMB_ID) >= 0) ? "" : "SI",
        enviado_por: us.usuario, recibido: ahora
      };
      filas.push(cab.map(c => v[c] === undefined ? "" : v[c]));
      return;
    }
    const vals = r.valores || r.conteos || {};
    calculados.forEach(c => { vals[c.clave] = calcFormula_(c.formula, vals); });      // el servidor repite la cuenta: el dato no depende del celular
    // Los datos nunca se pierden: si el registro es de un sub fundo o plantilla sin permiso
    // (por ejemplo, se quitó el acceso mientras el celular estaba sin señal), se guarda y se marca.
    // Un registro guardado en el celular por la versión anterior (sin sub fundo) no se marca.
    const permitido = us.rol === "admin" || r.sub_fundo === undefined ||
      (us.subfundos.indexOf(String(r.sub_fundo || "")) >= 0 && us.plantillas.indexOf(String(r.plantilla_id || "")) >= 0);
    const valores = {
      id: r.id, fecha: r.fecha, hora: r.hora, usuario: r.usuario || "", evaluador: r.evaluador,
      plantilla: r.plantilla_nombre || "", version_plantilla: r.plantilla_version || "",
      campana: r.campana || "", sede: r.sede || "", cultivo: r.cultivo || "", sub_fundo: r.sub_fundo || "",
      fundo: r.fundo, modulo: r.modulo || "", lote: r.lote, turno: r.turno || "", valvula: r.valvula || "", sector: r.sector || "",
      pep: r.pep || "", variedad: r.variedad || "", etapa: r.etapa || "", planta: r.planta,
      dias_desde_inicio_campana: r.dias_campana === undefined ? "" : r.dias_campana,
      semana_cultivo: r.semana_cultivo === undefined ? "" : r.semana_cultivo,
      latitud: r.lat, longitud: r.lon, precision_m: r.prec,
      total_conteos: r.total_conteos !== undefined ? r.total_conteos : (r.total === undefined ? "" : r.total),
      observaciones: r.obs, codigo_muestra: r.codigo_muestra || "", duracion_s: r.duracion_s === undefined ? "" : r.duracion_s,
      area_ha: r.area_ha === undefined ? "" : r.area_ha, n_fotos: r.n_fotos || 0, alerta_campana: alertaCampana_(r),
      alerta_permiso: permitido ? "" : "SI", enviado_por: us.usuario, recibido: r._recibido ? new Date(r._recibido) : ahora,
      corrige_a: r.corrige_a || ""
    };
    Object.keys(vals).forEach(p => valores[p] = vals[p]);
    filas.push(cab.map(c => valores[c] === undefined ? "" : valores[c]));
  });

  if (filas.length) {
    const desde = sh.getLastRow() + 1;
    asegurarTamano_(sh, desde + filas.length - 1, cab.length);
    if (mod && mod.id === "soporte") {      // placa, fundo, centro de costo, código SAP…: texto, para no perder ceros ni convertir fechas
      COMB_TEXTO.concat(["fecha_abastecimiento"]).forEach(c => { const k = cab.indexOf(c); if (k >= 0) sh.getRange(desde, k + 1, filas.length, 1).setNumberFormat("@"); });
    }
    sh.getRange(desde, 1, filas.length, cab.length).setValues(filas);
  }
  return { ids: ids, nuevos: filas.length, rechazados: rechazados };
}

/* ============================ DESCARGA POR RANGO DE FECHAS ============================ */

// Devuelve las filas de UNA cartilla entre dos fechas (inclusive) para que la app arme el CSV.
// d: { plantilla_id, desde, hasta, anulados (true para incluir las ANULADAS) }
const MAX_EXPORTAR = 20000;
function valorExportar_(v) {
  if (v instanceof Date) {
    return v.getFullYear() < 1950 ? Utilities.formatDate(v, tz_(), "HH:mm:ss") : Utilities.formatDate(v, tz_(), "yyyy-MM-dd");
  }
  return v === null || v === undefined ? "" : String(v);
}
function exportar_(d, us) {
  d = d || {};
  procesarRecepcion_();            // lo recién enviado debe estar ya en la hoja de la cartilla
  const desde = fechaValida_(String(d.desde || "")) ? String(d.desde) : "";
  const hasta = fechaValida_(String(d.hasta || "")) ? String(d.hasta) : "";
  if (!desde || !hasta) return fallo_("Indica la fecha desde y hasta");
  if (hasta < desde) return fallo_("La fecha hasta no puede ser anterior a la fecha desde");
  const pid = String(d.plantilla_id || "");
  const p = pid === COMB_ID ? PLA_COMBUSTIBLE : (plantillas_().find(x => x.id === pid) || null);
  if (!p) return fallo_("La cartilla ya no existe");
  const mod = modulo_(p.mod_eval) || MODULOS[0];
  if (us && us.rol === "supervisor" && us.mods.indexOf(mod.id) < 0) return fallo_("No tienes acceso a este módulo");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = null, propia = false;
  if (!mod.fija) {
    const g = PropertiesService.getScriptProperties().getProperty("hoja_" + p.id);
    sh = g ? ss.getSheetByName(g) : null;
    propia = !!sh;
  }
  if (!sh) sh = hojaExistente_(p, mod);
  if (!sh || sh.getLastRow() < 2) return { ok: true, cabecera: [], filas: [], total: 0, cartilla: p.nombre, modulo: mod.nombre, desde: desde, hasta: hasta, sin_hoja: !sh };
  const n = sh.getLastRow(), nc = sh.getLastColumn();
  const cab = sh.getRange(1, 1, 1, nc).getValues()[0].map(String);
  const sop = mod.id === "soporte";
  const iF = cab.indexOf(sop ? "fecha_registro" : "fecha");
  if (iF < 0) return fallo_("La hoja de la cartilla no tiene columna de fecha");
  const iE = cab.indexOf("estado_registro"), iP = cab.indexOf("plantilla");
  // 1) se lee solo la columna de fechas para ubicar las filas del rango
  const fechas = sh.getRange(2, iF + 1, n - 1, 1).getValues();
  let a = -1, b = -1;
  for (let i = 0; i < fechas.length; i++) {
    const fe = fechaTxt_(fechas[i][0]);
    if (fe >= desde && fe <= hasta) { if (a < 0) a = i; b = i; }
  }
  if (a < 0) return { ok: true, cabecera: cab, filas: [], total: 0, cartilla: p.nombre, modulo: mod.nombre, desde: desde, hasta: hasta };
  // 2) se leen solo las filas entre la primera y la última coincidencia
  const bloque = sh.getRange(2 + a, 1, b - a + 1, nc).getValues();
  const filas = [];
  let anulados = 0;
  for (let i = 0; i < bloque.length; i++) {
    const f = bloque[i], fe = fechaTxt_(f[iF]);
    if (fe < desde || fe > hasta) continue;
    if (!propia && !sop && iP >= 0 && f[iP] !== "" && normTxt_(f[iP]) !== normTxt_(p.nombre)) continue;   // hoja compartida por varias cartillas (versión 8)
    if (iE >= 0 && String(f[iE]) === "ANULADO") { anulados++; if (!d.anulados) continue; }
    filas.push(f.map(valorExportar_));
  }
  const truncado = filas.length > MAX_EXPORTAR;
  if (truncado) return fallo_("El rango tiene " + filas.length + " registros (máximo " + MAX_EXPORTAR + " por descarga). Elige un rango más corto.");
  return { ok: true, cabecera: cab, filas: filas, total: filas.length, anulados_omitidos: d.anulados ? 0 : anulados,
           cartilla: p.nombre, modulo: mod.nombre, desde: desde, hasta: hasta };
}

/* ============================ SUPERVISIÓN ============================ */

// Resumen de actividad entre dos fechas (por defecto, hoy): quién registró, cuánto, a qué hora y en qué cartilla.
// Lee solo el final de cada hoja (las últimas 4000 filas) para no demorar.
function supervision_(d, us) {
  const alcance = us && us.rol === "supervisor" ? us.mods : null;     // null = todos los módulos (administrador)
  procesarRecepcion_();
  const hoy = hoy_();
  const desde = fechaValida_(String(d.desde || "")) ? String(d.desde) : hoy;
  let hasta = fechaValida_(String(d.hasta || "")) ? String(d.hasta) : hoy;
  if (hasta < desde) hasta = desde;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const fuentes = [];
  const agregar = (sh, mod) => { if (sh && (!alcance || alcance.indexOf(mod.id) >= 0) && !fuentes.some(x => x.sh === sh)) fuentes.push({ sh: sh, mod: mod }); };
  plantillas_().forEach(p => {
    const g = props.getProperty("hoja_" + p.id);
    if (g) agregar(ss.getSheetByName(g), modulo_(p.mod_eval) || MODULOS[0]);
  });
  MODULOS.forEach(m => {
    let sh = ss.getSheetByName(m.hoja);
    if (!sh && m.id === "fitosanidad") sh = ss.getSheetByName(HOJA_VIEJA);
    agregar(sh, m);
  });
  const porUsuario = {}, porCartilla = {};
  let total = 0, anulados = 0, alertas = 0, truncado = false;
  fuentes.forEach(fu => {
    const sh = fu.sh, n = sh.getLastRow();
    if (n < 2) return;
    const cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const ix = c => cab.indexOf(c);
    const sop = fu.mod.id === "soporte";
    const iF = ix(sop ? "fecha_registro" : "fecha"), iU = ix("usuario"), iN = ix(sop ? "registrado_por" : "evaluador");
    const iH = ix("hora"), iE = ix("estado_registro"), iP = ix("plantilla"), iA = ix("alerta_permiso");
    if (iF < 0 || iU < 0) return;
    const ini = Math.max(2, n - 3999);
    const filas = sh.getRange(ini, 1, n - ini + 1, cab.length).getValues();
    if (ini > 2 && filas.length && fechaTxt_(filas[0][iF]) > desde) truncado = true;
    filas.forEach(f => {
      const fe = fechaTxt_(f[iF]);
      if (fe < desde || fe > hasta) return;
      if (iE >= 0 && String(f[iE]) === "ANULADO") { anulados++; return; }
      const u = String(f[iU]).trim().toLowerCase();
      const cart = fu.mod.nombre + " - " + (sop ? "Reserva de combustible" : (iP >= 0 && f[iP] ? String(f[iP]) : "Sin cartilla"));
      const x = porUsuario[u] = porUsuario[u] || { usuario: u, nombre: iN >= 0 ? String(f[iN]) : u, registros: 0, ultima: "", cartillas: {} };
      x.registros++;
      x.cartillas[cart] = (x.cartillas[cart] || 0) + 1;
      const marca = fe + " " + (iH >= 0 ? String(f[iH]).slice(0, 5) : "");
      if (marca > x.ultima) x.ultima = marca;
      porCartilla[cart] = (porCartilla[cart] || 0) + 1;
      if (iA >= 0 && String(f[iA]) === "SI") alertas++;
      total++;
    });
  });
  let activos = usuarios_().filter(u => u.activo && u.rol === "evaluador");
  if (alcance) {      // solo quienes tienen alguna cartilla de sus módulos
    const ids = {}; plantillas_().forEach(p => { if (alcance.indexOf((modulo_(p.mod_eval) || MODULOS[0]).id) >= 0) ids[p.id] = 1; });
    if (alcance.indexOf("soporte") >= 0) { ids[COMB_ID] = 1; ids[ACU_ID] = 1; ids[ACU_SEG] = 1; ids[ACU_GER] = 1; }
    activos = activos.filter(u => u.plantillas.some(x => ids[x]));
  }
  return {
    ok: true, desde: desde, hasta: hasta, total: total, anulados: anulados, alertas: alertas, truncado: truncado,
    por_usuario: Object.keys(porUsuario).map(k => porUsuario[k]).sort((a, b) => b.registros - a.registros),
    por_cartilla: Object.keys(porCartilla).map(k => ({ cartilla: k, registros: porCartilla[k] })).sort((a, b) => b.registros - a.registros),
    sin_actividad: activos.filter(u => !porUsuario[u.usuario]).map(u => ({ usuario: u.usuario, nombre: u.nombre })),
    evaluadores_activos: activos.length,
    recepcion_pendientes: recepcionEstado_().n
  };
}


/* ============================ v13: FOTOS, CIERRE DE CAMPAÑAS, RUTA ============================ */

const HOJA_FOTOS = "Fotos";
const FOTO_MAX_B64 = 3500000;     // ~2,6 MB de imagen; la app envía ~150 KB

function carpetaFotos_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty("FOTOS_CARPETA");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se vuelve a crear */ } }
  const f = DriveApp.createFolder("Fotos evaluaciones - " + SpreadsheetApp.getActiveSpreadsheet().getName());
  props.setProperty("FOTOS_CARPETA", f.getId());
  return f;
}
function subcarpeta_(raiz, nombre) {
  const it = raiz.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : raiz.createFolder(nombre);
}
function hojaFotos_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(HOJA_FOTOS);
  if (!sh) {
    sh = ss.insertSheet(HOJA_FOTOS);
    sh.getRange(1, 1, 1, 8).setValues([["fecha_evaluacion", "codigo_muestra", "registro_id", "n", "usuario", "enlace", "archivo", "subido"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
// Idempotente: si la app reintenta, el archivo (nombre = registro + número) no se duplica.
function fotoSubir_(d, us) {
  const id = String(d.reg_id || ""), n = parseInt(d.n, 10) || 1;
  if (!/^[\w\-|.]{3,80}$/.test(id)) return { ok: false, error: "registro no válido" };
  let b64 = String(d.data || "");
  const m = /^data:image\/jpeg;base64,/.exec(b64);
  if (!m) return { ok: false, error: "formato de foto no válido" };
  b64 = b64.slice(m[0].length);
  if (b64.length > FOTO_MAX_B64) return { ok: false, error: "foto demasiado grande" };
  const nombre = id.replace(/[^\w\-]/g, "_") + "_" + n + ".jpg";
  const fecha = fechaValida_(String(d.fecha || "")) ? String(d.fecha) : hoy_();
  const lock = LockService.getDocumentLock();         // bloqueo propio (no el general) solo para anotar en la hoja
  const carpeta = subcarpeta_(carpetaFotos_(), fecha.slice(0, 7));
  const sh = hojaFotos_();                              // primero la hoja: si algo falla aquí, no queda una foto sin su fila
  const ya = carpeta.getFilesByName(nombre);
  if (ya.hasNext()) return { ok: true, repetida: true, archivo: nombre };
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), "image/jpeg", nombre);
  const archivo = carpeta.createFile(blob);
  lock.waitLock(15000);
  try {
    sh.appendRow([fecha, String(d.codigo || ""), id, n, us.usuario, archivo.getUrl(), nombre, new Date()]);
  } finally { lock.releaseLock(); }
  return { ok: true, archivo: nombre };
}

// Una válvula cuya fecha de cierre ya pasó (cierre < hoy) pasa a CERRADO. Se revisa una vez al día (o a pedido).
function cerrarCampanasVencidas_(forzar) {
  const hoy = hoy_();
  const props = PropertiesService.getScriptProperties();
  if (!forzar && props.getProperty("CIERRE_DIA") === hoy) return 0;
  props.setProperty("CIERRE_DIA", hoy);
  const lista = maestra_();
  let n = 0;
  lista.forEach(x => { if (x.estado !== "CERRADO" && x.cierre_campana && x.cierre_campana < hoy) { x.estado = "CERRADO"; n++; } });
  if (n) { maestraEscribir_(lista); subirVersion_(); }
  return n;
}
// Para el menú de la hoja y para un activador diario opcional
function cerrarCampanasAhora() {
  const n = cerrarCampanasVencidas_(true);
  SpreadsheetApp.getUi().alert(n ? n + " válvulas pasaron a CERRADO." : "No hay campañas vencidas por cerrar.");
}
function cerrarCampanasDiario() { cerrarCampanasVencidas_(true); }

// Puntos GPS de las evaluaciones del periodo, para el mapa de recorrido (máx. 1500)
function ruta_(d, us) {
  const alcance = us && us.rol === "supervisor" ? us.mods : null;
  procesarRecepcion_();
  const hoy = hoy_();
  const desde = fechaValida_(String(d.desde || "")) ? String(d.desde) : hoy;
  let hasta = fechaValida_(String(d.hasta || "")) ? String(d.hasta) : hoy;
  if (hasta < desde) hasta = desde;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const pid = String(d.plantilla_id || "");
  const fuentes = [];
  const agregar = sh => { if (sh && !fuentes.some(x => x === sh)) fuentes.push(sh); };
  if (alcance && pid) { const pp = plantillas_().find(x => x.id === pid); if (!pp || alcance.indexOf((modulo_(pp.mod_eval) || MODULOS[0]).id) < 0) return fallo_("No tienes acceso a este módulo"); }
  plantillas_().forEach(p => {
    if (pid && p.id !== pid) return;
    if (alcance && alcance.indexOf((modulo_(p.mod_eval) || MODULOS[0]).id) < 0) return;
    const g = props.getProperty("hoja_" + p.id);
    if (g) agregar(ss.getSheetByName(g));
  });
  if (!pid) MODULOS.forEach(m => { if (m.id === "soporte") return; if (alcance && alcance.indexOf(m.id) < 0) return; let sh = ss.getSheetByName(m.hoja); if (!sh && m.id === "fitosanidad") sh = ss.getSheetByName(HOJA_VIEJA); agregar(sh); });
  const MAXP = 1500;
  const pts = [];
  let truncado = false;
  fuentes.forEach(sh => {
    const n = sh.getLastRow();
    if (n < 2 || truncado) return;
    const cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const ix = c => cab.indexOf(c);
    const iF = ix("fecha"), iH = ix("hora"), iN = ix("evaluador"), iU = ix("usuario"), iLa = ix("latitud"), iLo = ix("longitud");
    const iE = ix("estado_registro"), iC = ix("codigo_muestra"), iL = ix("lote"), iV = ix("valvula"), iP = ix("plantilla");
    if (iF < 0 || iLa < 0 || iLo < 0) return;
    const ini = Math.max(2, n - 3999);
    const filas = sh.getRange(ini, 1, n - ini + 1, cab.length).getValues();
    const pl = pid ? (plantillas_().find(x => x.id === pid) || {}).nombre : "";
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i], fe = fechaTxt_(f[iF]);
      if (fe < desde || fe > hasta) continue;
      if (iE >= 0 && String(f[iE]) === "ANULADO") continue;
      if (pl && iP >= 0 && f[iP] !== "" && normTxt_(f[iP]) !== normTxt_(pl)) continue;
      const la = Number(f[iLa]), lo = Number(f[iLo]);
      if (f[iLa] === "" || f[iLo] === "" || isNaN(la) || isNaN(lo)) continue;
      if (pts.length >= MAXP) { truncado = true; break; }
      pts.push([la, lo, fe + " " + (iH >= 0 ? String(f[iH]).slice(0, 5) : ""), String(iN >= 0 && f[iN] ? f[iN] : (iU >= 0 ? f[iU] : "")), iC >= 0 ? String(f[iC]) : "", [iL >= 0 ? f[iL] : "", iV >= 0 && f[iV] ? "V" + f[iV] : ""].filter(String).join(" ")]);
    }
  });
  return { ok: true, desde: desde, hasta: hasta, puntos: pts, truncado: truncado };
}


/* ============================ SOPORTE · ACUERDOS ============================ */
// Acuerdos de recorridos de campo y comités. Permisos (se asignan como "plantillas" del usuario):
//   acuerdos      → registrar acuerdos y ver los que registró
//   acuerdos_seg  → ver todos, marcar cumplimiento, conclusión y subir/quitar sustento
//   acuerdos_ger  → ver todos y escribir la observación de gerencia agrícola
// El administrador puede todo. "Dentro / fuera de plazo" se calcula solo (fecha real vs fecha de cumplimiento).
const HOJA_ACU = "Acuerdos", HOJA_ACU_ARCH = "Acuerdos_Archivos", HOJA_ACU_HIST = "Acuerdos_Historial";
const ACU_COLS = ["id","fecha","fundo","jefatura","origen","responsable","acuerdo","motivo","fecha_cumplimiento","estado","fecha_real",
                  "plazo","conclusion","obs_gerencia","n_archivos","registrado_por","creado","actualizado_por","actualizado","anulado"];
const ACU_FECHAS = ["fecha","fecha_cumplimiento","fecha_real"];
const ACU_ESTADOS = ["PENDIENTE","CUMPLIDO","NO CUMPLIDO"];
const ACU_ORIGENES = ["Recorrido de campo","Comité","Otro"];
const ACU_MAX_B64 = 9000000;      // ~6,5 MB por archivo
const ACU_TIPOS = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/plain": "txt", "application/vnd.ms-powerpoint": "ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx" };

function acuPerm_(us) {
  const adm = us.rol === "admin", pl = us.plantillas || [];
  return { admin: adm, reg: adm || pl.indexOf(ACU_ID) >= 0 || pl.indexOf(ACU_SEG) >= 0,
           seg: adm || pl.indexOf(ACU_SEG) >= 0, ger: adm || pl.indexOf(ACU_GER) >= 0 };
}
function hojaAcu_(nombre, cols, textoCols) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    asegurarTamano_(sh, 2, cols.length);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight("bold");
    sh.setFrozenRows(1);
    (textoCols || []).forEach(c => sh.getRange(1, cols.indexOf(c) + 1, sh.getMaxRows(), 1).setNumberFormat("@"));
  }
  return sh;
}
function acuHoja_() { return hojaAcu_(HOJA_ACU, ACU_COLS, ACU_FECHAS.concat(["id"])); }
function acuLeer_() {
  const sh = acuHoja_(), n = sh.getLastRow();
  if (n < 2) return [];
  const vals = sh.getRange(2, 1, n - 1, ACU_COLS.length).getValues();
  const out = [];
  vals.forEach((v, i) => {
    if (!String(v[0] || "").trim()) return;
    const o = { fila: i + 2 };
    ACU_COLS.forEach((c, j) => { o[c] = ACU_FECHAS.indexOf(c) >= 0 ? fechaTxt_(v[j]) : (v[j] instanceof Date ? v[j].toISOString() : String(v[j] === undefined || v[j] === null ? "" : v[j])); });
    o.n_archivos = Number(o.n_archivos) || 0;
    out.push(o);
  });
  return out;
}
function acuEscribir_(o) {
  const sh = acuHoja_();
  const fila = ACU_COLS.map(c => o[c] === undefined || o[c] === null ? "" : o[c]);
  if (o.fila) { sh.getRange(o.fila, 1, 1, ACU_COLS.length).setValues([fila]); return o.fila; }
  asegurarTamano_(sh, sh.getLastRow() + 1, ACU_COLS.length);
  sh.appendRow(fila);
  return sh.getLastRow();
}
function acuPlazo_(o) {
  if (o.estado === "CUMPLIDO") return o.fecha_real && o.fecha_real <= o.fecha_cumplimiento ? "DENTRO DE PLAZO" : "FUERA DE PLAZO";
  if (o.estado === "NO CUMPLIDO") return "FUERA DE PLAZO";
  return hoy_() > o.fecha_cumplimiento ? "VENCIDO" : "EN PLAZO";
}
function acuHist_(id, us, texto) {
  const sh = hojaAcu_(HOJA_ACU_HIST, ["fecha","acuerdo_id","usuario","cambio"]);
  asegurarTamano_(sh, sh.getLastRow() + 1, 4);
  sh.appendRow([new Date(), id, us.usuario, texto]);
}
function acuArchivos_() {
  const sh = hojaAcu_(HOJA_ACU_ARCH, ["acuerdo_id","archivo_id","nombre","tipo","enlace","subido_por","subido","drive_id"]);
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 8).getValues().filter(v => v[0]).map((v, i) => ({
    fila: i + 2, acuerdo_id: String(v[0]), archivo_id: String(v[1]), nombre: String(v[2]), tipo: String(v[3]),
    enlace: String(v[4]), subido_por: String(v[5]), subido: v[6] instanceof Date ? v[6].toISOString() : String(v[6]), drive_id: String(v[7])
  }));
}
function acuVisible_(o, us, pm) { return pm.seg || pm.ger || o.registrado_por === us.usuario; }
function acuSalida_(o, archivos) {
  const r = {};
  ACU_COLS.forEach(c => { r[c] = o[c]; });
  r.plazo = acuPlazo_(o);
  r.archivos = (archivos[o.id] || []).map(a => ({ archivo_id: a.archivo_id, nombre: a.nombre, tipo: a.tipo, enlace: a.enlace, subido_por: a.subido_por }));
  return r;
}

function acuerdoListar_(d, us) {
  const pm = acuPerm_(us);
  if (!pm.reg && !pm.ger) return fallo_("No tienes permiso para ver acuerdos");
  const arch = {};
  acuArchivos_().forEach(a => { (arch[a.acuerdo_id] = arch[a.acuerdo_id] || []).push(a); });
  const lista = acuLeer_().filter(o => o.anulado !== "SI" && acuVisible_(o, us, pm)).map(o => acuSalida_(o, arch));
  lista.sort((a, b) => (a.fecha_cumplimiento < b.fecha_cumplimiento ? -1 : a.fecha_cumplimiento > b.fecha_cumplimiento ? 1 : 0));
  return { ok: true, acuerdos: lista, permisos: { registrar: pm.reg, seguimiento: pm.seg, gerencia: pm.ger, admin: pm.admin }, hoy: hoy_() };
}

function acuerdoGuardar_(d, us) {
  const pm = acuPerm_(us), a = d.acuerdo || {};
  const id = String(a.id || "");
  if (!/^[\w\-]{6,60}$/.test(id)) return fallo_("Código de acuerdo no válido");
  const todos = acuLeer_();
  const prev = todos.find(o => o.id === id);
  const txt = (v, max) => limpiar_(v).slice(0, max);
  if (!prev) {
    if (!pm.reg) return fallo_("No tienes permiso para registrar acuerdos");
    const o = {
      id: id, fecha: String(a.fecha || ""), fundo: txt(a.fundo, 80), jefatura: txt(a.jefatura, 60),
      origen: canon_(a.origen, ACU_ORIGENES) || "Recorrido de campo",
      responsable: txt(a.responsable, 80), acuerdo: String(a.acuerdo || "").trim().slice(0, 1500), motivo: String(a.motivo || "").trim().slice(0, 1500),
      fecha_cumplimiento: String(a.fecha_cumplimiento || ""), estado: "PENDIENTE", fecha_real: "", plazo: "", conclusion: "", obs_gerencia: "",
      n_archivos: 0, registrado_por: us.usuario, creado: new Date(), actualizado_por: "", actualizado: "", anulado: ""
    };
    if (!fechaValida_(o.fecha)) return fallo_("La fecha del acuerdo no es válida");
    if (!fechaValida_(o.fecha_cumplimiento)) return fallo_("La fecha de cumplimiento no es válida");
    if (o.fecha_cumplimiento < o.fecha) return fallo_("La fecha de cumplimiento no puede ser anterior a la fecha del acuerdo");
    if (!o.fundo) return fallo_("Falta el fundo");
    if (!o.responsable) return fallo_("Falta el responsable");
    if (!o.acuerdo) return fallo_("Falta la descripción del acuerdo");
    o.plazo = acuPlazo_(o);
    acuEscribir_(o);
    acuHist_(id, us, "Registrado");
    return { ok: true, creado: true, id: id };
  }
  if (prev.anulado === "SI") return fallo_("El acuerdo está anulado");
  const cambios = [];
  const set = (campo, valor) => { if (String(prev[campo]) !== String(valor)) { cambios.push(campo + ": " + (prev[campo] || "—") + " → " + (valor || "—")); prev[campo] = valor; } };
  // datos del acuerdo: administrador, seguimiento, o quien lo registró mientras siga pendiente
  const puedeBase = pm.admin || pm.seg || (prev.registrado_por === us.usuario && prev.estado === "PENDIENTE");
  if (puedeBase && a.acuerdo !== undefined) {
    const f = String(a.fecha || prev.fecha), fc = String(a.fecha_cumplimiento || prev.fecha_cumplimiento);
    if (!fechaValida_(f) || !fechaValida_(fc)) return fallo_("Las fechas no son válidas");
    if (fc < f) return fallo_("La fecha de cumplimiento no puede ser anterior a la fecha del acuerdo");
    const fundo = txt(a.fundo, 80), resp = txt(a.responsable, 80), desc = String(a.acuerdo || "").trim().slice(0, 1500);
    if (!fundo || !resp || !desc) return fallo_("Faltan fundo, responsable o descripción");
    set("fecha", f); set("fecha_cumplimiento", fc); set("fundo", fundo); set("responsable", resp); set("acuerdo", desc);
    set("jefatura", txt(a.jefatura, 60)); set("origen", canon_(a.origen, ACU_ORIGENES) || prev.origen);
    set("motivo", String(a.motivo || "").trim().slice(0, 1500));
  }
  if (a.estado !== undefined || a.conclusion !== undefined) {
    if (!pm.seg) return fallo_("No tienes permiso para el seguimiento");
    const est = a.estado === undefined ? prev.estado : canon_(a.estado, ACU_ESTADOS);
    if (!est) return fallo_("Estado no válido");
    let fr = a.fecha_real === undefined ? prev.fecha_real : String(a.fecha_real || "");
    if (est === "CUMPLIDO") {
      if (!fr) fr = hoy_();
      if (!fechaValida_(fr)) return fallo_("La fecha real de cumplimiento no es válida");
      if (fr > hoy_()) return fallo_("La fecha real no puede ser futura");
    } else fr = "";
    set("estado", est); set("fecha_real", fr);
    if (a.conclusion !== undefined) set("conclusion", String(a.conclusion || "").trim().slice(0, 1500));
  }
  if (a.obs_gerencia !== undefined) {
    if (!pm.ger) return fallo_("No tienes permiso para la observación de gerencia");
    set("obs_gerencia", String(a.obs_gerencia || "").trim().slice(0, 1500));
  }
  if (!cambios.length) return { ok: true, sinCambios: true, id: id };
  prev.plazo = acuPlazo_(prev);
  prev.actualizado_por = us.usuario; prev.actualizado = new Date();
  acuEscribir_(prev);
  acuHist_(id, us, cambios.join(" | ").slice(0, 900));
  return { ok: true, id: id };
}

function acuerdoAnular_(d, us) {
  const pm = acuPerm_(us), id = String(d.id || "");
  const o = acuLeer_().find(x => x.id === id);
  if (!o) return fallo_("No se encontró el acuerdo");
  if (!(pm.admin || (o.registrado_por === us.usuario && o.estado === "PENDIENTE"))) return fallo_("No tienes permiso para anular este acuerdo");
  o.anulado = "SI"; o.actualizado_por = us.usuario; o.actualizado = new Date();
  acuEscribir_(o);
  acuHist_(id, us, "Anulado" + (d.motivo ? ": " + limpiar_(d.motivo).slice(0, 200) : ""));
  return { ok: true };
}

function carpetaAcuerdos_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("ACUERDOS_CARPETA");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se vuelve a crear */ } }
  const f = DriveApp.createFolder("Sustento de acuerdos - " + SpreadsheetApp.getActiveSpreadsheet().getName());
  props.setProperty("ACUERDOS_CARPETA", f.getId());
  return f;
}
// Sin el bloqueo general (los archivos pesan). Idempotente por archivo_id: un reintento no duplica.
function acuerdoArchivo_(d, us) {
  const pm = acuPerm_(us), id = String(d.acuerdo_id || "");
  const cid = String(d.archivo_id || "");
  if (!/^[\w\-]{6,60}$/.test(id) || !/^[\w\-]{4,40}$/.test(cid)) return fallo_("Datos del archivo no válidos");
  const o = acuLeer_().find(x => x.id === id);
  if (!o || o.anulado === "SI") return fallo_("No se encontró el acuerdo");
  if (!(pm.seg || (o.registrado_por === us.usuario && pm.reg))) return fallo_("No tienes permiso para adjuntar archivos");
  let b64 = String(d.data || "");
  const m = /^data:([\w.+\-\/]+);base64,/.exec(b64);
  const tipo = m ? m[1] : String(d.tipo || "");
  if (m) b64 = b64.slice(m[0].length);
  if (!ACU_TIPOS[tipo]) return fallo_("Tipo de archivo no permitido (usa imagen, PDF, Word, Excel, PowerPoint o texto)");
  if (!b64 || b64.length > ACU_MAX_B64) return fallo_("Archivo vacío o demasiado grande (máx. 6 MB)");
  const base = limpiar_(d.nombre || "archivo").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^\w\- ]/g, "_").slice(0, 60) || "archivo";
  const nombre = cid + "_" + base + "." + ACU_TIPOS[tipo];
  const sh = hojaAcu_(HOJA_ACU_ARCH, ["acuerdo_id","archivo_id","nombre","tipo","enlace","subido_por","subido","drive_id"]);
  if (acuArchivos_().some(a => a.archivo_id === cid)) return { ok: true, repetida: true };
  const carpeta = subcarpeta_(carpetaAcuerdos_(), id);
  const archivo = carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(b64), tipo, nombre));
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try {
    asegurarTamano_(sh, sh.getLastRow() + 1, 8);
    sh.appendRow([id, cid, nombre, tipo, archivo.getUrl(), us.usuario, new Date(), archivo.getId()]);
    const fresco = acuLeer_().find(x => x.id === id);
    if (fresco) acuHoja_().getRange(fresco.fila, ACU_COLS.indexOf("n_archivos") + 1).setValue(acuArchivos_().filter(a => a.acuerdo_id === id).length);
    acuHist_(id, us, "Archivo adjunto: " + nombre);
  } finally { lock.releaseLock(); }
  return { ok: true, archivo_id: cid, enlace: archivo.getUrl(), nombre: nombre };
}
function acuerdoArchivoQuitar_(d, us) {
  const pm = acuPerm_(us);
  if (!pm.seg) return fallo_("No tienes permiso para quitar archivos");
  const a = acuArchivos_().find(x => x.archivo_id === String(d.archivo_id || ""));
  if (!a) return fallo_("No se encontró el archivo");
  try { DriveApp.getFileById(a.drive_id).setTrashed(true); } catch (e) { /* ya no estaba */ }
  const sh = hojaAcu_(HOJA_ACU_ARCH, ["acuerdo_id","archivo_id","nombre","tipo","enlace","subido_por","subido","drive_id"]);
  sh.deleteRow(a.fila);
  const o = acuLeer_().find(x => x.id === a.acuerdo_id);
  if (o) acuHoja_().getRange(o.fila, ACU_COLS.indexOf("n_archivos") + 1).setValue(acuArchivos_().filter(x => x.acuerdo_id === o.id).length);
  acuHist_(a.acuerdo_id, us, "Archivo quitado: " + a.nombre);
  return { ok: true };
}


/* ============================ PRESUPUESTO DE MANO DE OBRA ============================ */
// El administrador sube el presupuesto y lo ejecutado (por lote, actividad y mes). Jefes y supervisores con el permiso
// «ptto_mo» ven solo los lotes de sus sub fundos. Las cifras son tal cual se cargan: la app no inventa ni corrige datos.
const HOJA_PTTO = "Ptto_MO", HOJA_EJEC = "Ejec_MO";
const PTTO_COLS = ["clave","sub_fundo","modulo","lote","actividad","periodo","soles","jornales","cargado","cargado_por"];
function pttoHoja_(tipo) {
  const nombre = tipo === "ptto" ? HOJA_PTTO : HOJA_EJEC;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    asegurarTamano_(sh, 2, PTTO_COLS.length);
    sh.getRange(1, 1, 1, PTTO_COLS.length).setValues([PTTO_COLS.map(c => (tipo === "ptto" || c !== "soles" && c !== "jornales") ? c : (c === "soles" ? "soles_ejecutados" : "jornales_ejecutados"))]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function pttoNum_(v) {
  if (typeof v === "number") return isFinite(v) ? v : NaN;
  const x = Number(String(v === undefined || v === null ? "" : v).trim());
  return String(v).trim() === "" ? NaN : x;
}
function pttoClave_(f) { return [f.sub_fundo, f.modulo, f.lote, f.actividad, f.periodo].map(normTxt_).join("|"); }

function pttoCargar_(d, admin) {
  const tipo = d.tipo === "ptto" || d.tipo === "ejec" ? d.tipo : "";
  if (!tipo) return fallo_("Indica si es presupuesto o ejecutado");
  const filas = Array.isArray(d.filas) ? d.filas : [];
  if (!filas.length || filas.length > 2000) return fallo_("Cada envío debe traer entre 1 y 2000 filas");
  const cargaId = String(d.carga_id || ""), lote = Number(d.lote_n) || 0;
  if (!/^[\w\-]{6,60}$/.test(cargaId)) return fallo_("Código de carga no válido");
  const props = PropertiesService.getScriptProperties();
  const marca = cargaId + ":" + lote;
  if (props.getProperty("PTTO_ULT_" + tipo) === marca) return { ok: true, repetido: true };     // reintento del mismo envío
  const corte = String(d.corte || "");
  if (lote === 0 && !fechaValida_(corte)) return fallo_("Indica la fecha de corte de los datos (día hasta el que llega la información)");
  const limpias = {}, orden = [], errores = [];
  filas.forEach((f, i) => {
    const o = { sub_fundo: limpiar_(f.sub_fundo).slice(0, 40), modulo: limpiar_(f.modulo).slice(0, 40), lote: limpiar_(f.lote).slice(0, 40),
                actividad: limpiar_(f.actividad).slice(0, 80), periodo: String(f.periodo || "").trim() };
    const soles = pttoNum_(f.soles), jor = f.jornales === "" || f.jornales === undefined || f.jornales === null ? 0 : pttoNum_(f.jornales);
    if (!o.sub_fundo || !o.lote || !o.actividad) { errores.push("Fila " + (i + 1) + ": falta sub fundo, lote o actividad"); return; }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.periodo)) { errores.push("Fila " + (i + 1) + ": periodo no válido (" + o.periodo + ")"); return; }
    if (!isFinite(soles) || Math.abs(soles) > 1e9) { errores.push("Fila " + (i + 1) + ": monto no válido"); return; }
    if (!isFinite(jor) || Math.abs(jor) > 1e7) { errores.push("Fila " + (i + 1) + ": jornales no válidos"); return; }
    o.soles = Math.round(soles * 100) / 100; o.jornales = Math.round(jor * 100) / 100;
    const k = pttoClave_(o);
    if (limpias[k]) { limpias[k].soles = Math.round((limpias[k].soles + o.soles) * 100) / 100; limpias[k].jornales = Math.round((limpias[k].jornales + o.jornales) * 100) / 100; }
    else { limpias[k] = o; orden.push(k); }
  });
  if (errores.length) return { ok: false, error: "Hay filas con errores; no se cargó nada. " + errores.slice(0, 5).join(" · ") + (errores.length > 5 ? " (y " + (errores.length - 5) + " más)" : "") };
  const sh = pttoHoja_(tipo), ahora = new Date();
  const nuevas = orden.map(k => { const o = limpias[k]; return [k, o.sub_fundo, o.modulo, o.lote, o.actividad, o.periodo, o.soles, o.jornales, ahora, admin.usuario]; });
  let reemplazadas = 0;
  const n = sh.getLastRow();
  if (d.reemplazar) {
    if (lote === 0 && n > 1) { sh.getRange(2, 1, n - 1, PTTO_COLS.length).clearContent(); }
    const ini = lote === 0 ? 1 : sh.getLastRow();
    asegurarTamano_(sh, ini + nuevas.length + 1, PTTO_COLS.length);
    sh.getRange(ini + 1, 1, nuevas.length, PTTO_COLS.length).setValues(nuevas);
  } else {
    // sumar/actualizar solo las filas que llegan; las demás quedan como están
    const exist = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues() : [];
    const pos = {}; exist.forEach((r, i) => { pos[String(r[0])] = i + 2; });
    const aAnadir = [];
    nuevas.forEach(f => { if (pos[f[0]]) { sh.getRange(pos[f[0]], 1, 1, PTTO_COLS.length).setValues([f]); reemplazadas++; } else aAnadir.push(f); });
    if (aAnadir.length) { const ini = sh.getLastRow(); asegurarTamano_(sh, ini + aAnadir.length + 1, PTTO_COLS.length); sh.getRange(ini + 1, 1, aAnadir.length, PTTO_COLS.length).setValues(aAnadir); }
  }
  props.setProperty("PTTO_ULT_" + tipo, marca);
  if (lote === 0 && corte) props.setProperty("PTTO_CORTE_" + tipo, corte);
  props.setProperty("PTTO_ACT_" + tipo, Utilities.formatDate(ahora, tz_(), "yyyy-MM-dd HH:mm"));
  // ¿Los lotes coinciden con el programa de producción? (si no, el jefe no los verá o verá cifras sueltas)
  const conocidos = {}; maestraCache_().forEach(m => { conocidos[[m.sub_fundo, m.modulo, m.lote].map(normTxt_).join("|")] = 1; });
  const sinMatch = {};
  nuevas.forEach(f => { const k = [f[1], f[2], f[3]].map(normTxt_).join("|"); if (!conocidos[k]) sinMatch[f[1] + " · " + f[2] + " · " + f[3]] = 1; });
  return { ok: true, cargadas: nuevas.length, reemplazadas: reemplazadas, sin_match: Object.keys(sinMatch).slice(0, 15), sin_match_n: Object.keys(sinMatch).length };
}

function pttoVer_(d, us) {
  const adm = us.rol === "admin";
  if (!adm && (us.plantillas || []).indexOf(PTTO_ID) < 0) return fallo_("No tienes permiso para ver el presupuesto");
  const hoy = hoy_();
  const desde = /^\d{4}-\d{2}$/.test(String(d.desde || "")) ? d.desde : hoy.slice(0, 4) + "-01";
  const hasta = /^\d{4}-\d{2}$/.test(String(d.hasta || "")) ? d.hasta : hoy.slice(0, 7);
  const permitidos = adm ? null : (us.subfundos || []).map(normTxt_);
  const filtroSf = d.sub_fundo ? normTxt_(d.sub_fundo) : "";
  const acum = {}, subf = {}, props = PropertiesService.getScriptProperties();
  ["ptto", "ejec"].forEach(tipo => {
    const sh = pttoHoja_(tipo), n = sh.getLastRow();
    if (n < 2) return;
    sh.getRange(2, 2, n - 1, 7).getValues().forEach(r => {      // sub_fundo, modulo, lote, actividad, periodo, soles, jornales
      const sf = String(r[0]);
      if (!sf) return;
      if (permitidos && permitidos.indexOf(normTxt_(sf)) < 0) return;
      subf[sf] = 1;
      if (filtroSf && normTxt_(sf) !== filtroSf) return;
      const k = [sf, r[1], r[2], r[3]].join("\u0001");
      const a = acum[k] || (acum[k] = { sf: sf, mo: String(r[1]), lo: String(r[2]), ac: String(r[3]), ps: 0, pj: 0, es: 0, ej: 0, pt: 0 });
      const per = String(r[4]), soles = Number(r[5]) || 0, jor = Number(r[6]) || 0;
      if (tipo === "ptto") { a.pt += soles; if (per >= desde && per <= hasta) { a.ps += soles; a.pj += jor; } }
      else if (per >= desde && per <= hasta) { a.es += soles; a.ej += jor; }
    });
  });
  const r2 = x => Math.round(x * 100) / 100;
  const filas = Object.keys(acum).map(k => { const a = acum[k]; return [a.sf, a.mo, a.lo, a.ac, r2(a.ps), r2(a.pj), r2(a.es), r2(a.ej), r2(a.pt)]; });
  return { ok: true, desde: desde, hasta: hasta, filas: filas, sub_fundos: Object.keys(subf).sort(),
           corte: { ptto: props.getProperty("PTTO_CORTE_ptto") || "", ejec: props.getProperty("PTTO_CORTE_ejec") || "" },
           actualizado: { ptto: props.getProperty("PTTO_ACT_ptto") || "", ejec: props.getProperty("PTTO_ACT_ejec") || "" } };
}


/* ============================ CARTILLA "Eval. Raíz" (módulo Fenología) ============================ */
// Por válvula: 6 plantas (maceta) > 4 cuadrantes > 5 zonas (A–E). Cada zona es una fila: sustrato + RFJB, RFJ, RFS, RE, SR.
// El orden es estricto (no se salta nada) y la app alerta si una zona o una planta completa queda toda en cero.
// «Total raíz» suma desde RFJ en adelante (RFJ + RFS + RE + SR): RFJB no entra.
const RAIZ_NOMBRE = "Eval. Raíz";
function sembrarPlantillaRaiz_() {
  const pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("SEMILLA_RAIZ_V18")) return;
  if (!plantillas_().some(x => x.nombre.toLowerCase() === RAIZ_NOMBRE.toLowerCase())) {
    const G = "Datos generales";
    const cnt = (clave, nombre, grupo, capa, extra) => Object.assign({ clave: clave, nombre: nombre, tipo: "conteo", grupo: grupo, capa: capa, obligatorio: true, min: 0, defecto: 0, activo: true }, extra || {});
    const campos = [
      { clave: "tipo_poda", nombre: "Tipo de poda (toda la válvula)", tipo: "lista", grupo: G, capa: "", obligatorio: true, opciones: ["Normal", "Adelantada", "Traspaso", "Siembra", "Ensayo", "Otro"], activo: true },
      cnt("num_planta", "N° de planta (maceta)", "Planta", "Planta", { min: 1, defecto: 1, contador: true }),
      { clave: "categoria_planta", nombre: "Categoría de la planta", tipo: "lista", grupo: "Planta", capa: "Planta", obligatorio: true, opciones: ["Normal", "Pequeña", "Defoliado"], activo: true },
      cnt("num_cuadrante", "N° de cuadrante (1 a 4)", "Cuadrante", "Cuadrante", { min: 1, defecto: 1, contador: true }),
      cnt("num_zona", "Zona (1=A · 2=B · 3=C · 4=D · 5=E)", "Zona", "Zona", { min: 1, defecto: 1, contador: true }),
      { clave: "sustrato", nombre: "Tipo de sustrato", tipo: "lista", grupo: "Zona", capa: "Zona", obligatorio: true, opciones: ["Fibra de coco", "Chip", "Polvillo", "Cascarilla de arroz", "Suelo", "Ideal"], activo: true },
      cnt("rfjb", "RFJB", "Raíces de la zona", "Zona"),
      cnt("rfj", "RFJ", "Raíces de la zona", "Zona"),
      cnt("rfs", "RFS", "Raíces de la zona", "Zona"),
      cnt("re", "RE", "Raíces de la zona", "Zona"),
      cnt("sr", "SR", "Raíces de la zona", "Zona"),
      { clave: "total_raiz", nombre: "Total raíz (RFJ + RFS + RE + SR)", tipo: "calculado", grupo: "Raíces de la zona", capa: "Zona", obligatorio: false,
        formula: { op: "suma", campos: ["rfj", "rfs", "re", "sr"] }, activo: true }
    ].map(normCampo_);
    const cfg = normCfg_({ nivel: "valvula", turno: "opcional", capas: ["Planta", "Cuadrante", "Zona"], limites: { Planta: 6, Cuadrante: 4, Zona: 5 },
                           alerta_ceros: true, etiquetas: { Zona: ["A", "B", "C", "D", "E"] }, fotos_max: 3 });
    const sh = hojaPlantillas_();
    asegurarTamano_(sh, sh.getLastRow() + 1, PLA_COLS.length);
    sh.appendRow([Utilities.getUuid(), RAIZ_NOMBRE, 1, "SI", JSON.stringify(campos), new Date(), "fenologia", JSON.stringify(cfg)]);
    subirVersion_();
  }
  pr.setProperty("SEMILLA_RAIZ_V18", "1");
}
