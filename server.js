require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS folios (
        id SERIAL PRIMARY KEY,
        codigo TEXT UNIQUE NOT NULL,
        usado INTEGER DEFAULT 0,
        giros_restantes INTEGER DEFAULT 1,
        tipo_giro_extra INTEGER DEFAULT 0,
        premio_asignado TEXT DEFAULT 'Sin asignar',
        premio_ganado TEXT,
        fecha_uso TEXT,
        etiqueta_par TEXT
      );

      ALTER TABLE folios ADD COLUMN IF NOT EXISTS etiqueta_par TEXT;

      CREATE TABLE IF NOT EXISTS configuracion_rifa (
        id INTEGER PRIMARY KEY,
        datos TEXT
      );
    `);
    console.log('✅ Conectado exitosamente a Supabase (PostgreSQL)');
  } catch (err) {
    console.error('❌ Error al conectar con Supabase:', err.message);
  }
}

const PREMIOS_DEFAULT = [
  { premio: "$300 pesos", cantidad: 1 },
  { premio: "$250 pesos", cantidad: 1 },
  { premio: "$150 pesos", cantidad: 1 },
  { premio: "$50 pesos", cantidad: 4 },
  { premio: "Bono de $20 pesos", cantidad: 30 }
];

const PALETA_SECCIONES = [
  { esPremio: true, color: "#FF4D4D" },
  { esPremio: true, color: "#4DA6FF" },
  { esPremio: true, color: "#FFD700" },
  { esPremio: true, color: "#4DFF88" },
  { esPremio: true, color: "#9b59b6" },
  { esPremio: true, color: "#00bcd4" },
  { esPremio: true, color: "#ec4899" },
  { esPremio: true, color: "#14b8a6" }
];

function normalizarListaPremios(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .map(item => ({
      premio: typeof item?.premio === 'string' ? item.premio.trim() : '',
      cantidad: Math.max(0, parseInt(item?.cantidad, 10) || 0)
    }))
    .filter(item => item.premio.length > 0 && item.cantidad > 0);
}

async function obtenerPremiosConfigActual() {
  const res = await pool.query("SELECT datos FROM configuracion_rifa WHERE id = 2");
  if (res.rows.length > 0 && res.rows[0].datos) {
    try {
      const parsed = JSON.parse(res.rows[0].datos);
      return Array.isArray(parsed) ? parsed : PREMIOS_DEFAULT;
    } catch (e) {
      return PREMIOS_DEFAULT;
    }
  }
  return PREMIOS_DEFAULT;
}

async function guardarPremiosConfigActual(lista) {
  const normalizada = Array.isArray(lista) ? normalizarListaPremios(lista) : [];
  await pool.query(
    `INSERT INTO configuracion_rifa (id, datos) VALUES (2, $1)
     ON CONFLICT (id) DO UPDATE SET datos = EXCLUDED.datos`,
    [JSON.stringify(normalizada)]
  );
  return normalizada;
}

function construirSeccionesRuleta(premiosConfig) {
  const nombresUnicos = [];
  for (const item of premiosConfig) {
    if (
      item.premio &&
      !nombresUnicos.includes(item.premio) &&
      item.premio !== "1 Giro Extra" &&
      item.premio !== "2 Giros Extras" &&
      item.premio !== "Suerte para la próxima"
    ) {
      nombresUnicos.push(item.premio);
    }
  }

  let nextId = 1;
  const secciones = nombresUnicos.map((nombrePremio, idx) => {
    const estilo = PALETA_SECCIONES[idx % PALETA_SECCIONES.length];
    return {
      id: nextId++,
      premio: nombrePremio,
      esPremio: true,
      color: estilo.color
    };
  });

  secciones.push({
    id: nextId++,
    premio: "1 Giro Extra",
    esPremio: false,
    esGiroExtra: true,
    color: "#ff8c00"
  });

  secciones.push({
    id: nextId++,
    premio: "2 Giros Extras",
    esPremio: false,
    esGiroExtra: true,
    color: "#e67e22"
  });

  secciones.push({
    id: nextId++,
    premio: "Suerte para la próxima",
    esPremio: false,
    color: "#CCCCCC"
  });

  return secciones;
}

function formatearDosDigitos(num) {
  if (num === 100 || num === 0) return "00";
  return String(num).padStart(2, "0");
}

function generarPares50() {
  const pares = [];
  for (let i = 1; i <= 50; i++) {
    const izq = formatearDosDigitos(i);
    const der = formatearDosDigitos(i + 50);
    pares.push(`${izq}-${der}`);
  }
  return pares;
}

async function main() {
  try {
    await initDB();

    const PORT = process.env.PORT || 3001;
    app.listen(PORT, () => {
      console.log(`Servidor Backend corriendo en el puerto ${PORT}`);
    });
  } catch (error) {
    console.error('Error al iniciar la aplicación:', error);
    process.exit(1);
  }
}

main();

function generarCodigo5() {
  const caracteres = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let resultado = '';
  for (let i = 0; i < 5; i++) {
    resultado += caracteres.charAt(Math.floor(Math.random() * caracteres.length));
  }
  return resultado;
}

app.get('/api/ruleta-config', async (req, res) => {
  try {
    const premiosConfig = await obtenerPremiosConfigActual();
    const secciones = construirSeccionesRuleta(premiosConfig);
    res.json({ secciones, premiosConfig });
  } catch (err) {
    console.error("Error al obtener configuración de ruleta:", err);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.get('/api/premios-config', async (req, res) => {
  try {
    const premiosConfig = await obtenerPremiosConfigActual();
    res.json({ premios: premiosConfig });
  } catch (err) {
    console.error("Error al obtener premios configurados:", err);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.post('/api/premios-config', async (req, res) => {
  try {
    const guardados = await guardarPremiosConfigActual(req.body?.premios);
    const secciones = construirSeccionesRuleta(guardados);
    res.json({ success: true, premios: guardados, secciones });
  } catch (err) {
    console.error("Error al guardar premios configurados:", err);
    res.status(500).json({ success: false, error: "Error al guardar premios" });
  }
});

// ==========================================
// ENDPOINTS PARA LA TABLA DE LA RIFA
// ==========================================

app.get('/api/rifa/numeros', async (req, res) => {
  try {
    const result = await pool.query("SELECT datos FROM configuracion_rifa WHERE id = 1");
    if (result.rows.length > 0 && result.rows[0].datos) {
      res.json(JSON.parse(result.rows[0].datos));
    } else {
      res.json({});
    }
  } catch (err) {
    console.error("Error al obtener los números de la rifa:", err);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.post('/api/rifa/guardar', async (req, res) => {
  try {
    const nuevosNumeros = req.body;
    const datosJsonString = JSON.stringify(nuevosNumeros);

    await pool.query(
      `INSERT INTO configuracion_rifa (id, datos) VALUES (1, $1) 
       ON CONFLICT (id) DO UPDATE SET datos = EXCLUDED.datos`,
      [datosJsonString]
    );

    res.json({ success: true, message: "Rifa guardada correctamente en la BD" });
  } catch (err) {
    console.error("Error al guardar la rifa en Supabase:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================

app.post('/api/girar', async (req, res) => {
  const { codigo } = req.body;
  const codigoLimpio = codigo ? codigo.trim().toUpperCase() : "";

  if (!codigoLimpio) {
    return res.status(400).json({ error: "Ingresa un folio de participación válido." });
  }

  try {
    const premiosConfig = await obtenerPremiosConfigActual();
    const secciones = construirSeccionesRuleta(premiosConfig);

    const result = await pool.query('SELECT * FROM folios WHERE codigo = $1', [codigoLimpio]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "El folio ingresado NO es válido o no está registrado." });
    }

    const folioReg = result.rows[0];

    if (folioReg.premio_asignado === 'Sin asignar' || !folioReg.premio_asignado) {
      return res.status(400).json({ error: "Este folio aún no tiene un premio asignado por el administrador." });
    }

    if (folioReg.usado === 1 && folioReg.giros_restantes <= 0) {
      return res.status(400).json({ 
        error: `Este folio ya agotó todos sus giros el ${folioReg.fecha_uso}.` 
      });
    }

    let indiceGanador;
    let nuevosGirosRestantes = folioReg.giros_restantes;

    if (folioReg.tipo_giro_extra === 2 && folioReg.giros_restantes === 3) {
      indiceGanador = secciones.findIndex(s => s.premio === "2 Giros Extras");
      nuevosGirosRestantes = 2;

      await pool.query('UPDATE folios SET giros_restantes = $1 WHERE id = $2', [nuevosGirosRestantes, folioReg.id]);

      return res.json({
        exito: true,
        indiceGanador: indiceGanador >= 0 ? indiceGanador : secciones.length - 2,
        resultado: secciones[indiceGanador >= 0 ? indiceGanador : secciones.length - 2],
        girosRestantes: nuevosGirosRestantes,
        esUltimoGiro: false,
        mensaje: "¡Felicidades! Caíste en 2 Giros Extras. ¡Presiona el botón para girar de nuevo!"
      });
    }
    else if (folioReg.tipo_giro_extra === 2 && folioReg.giros_restantes === 2) {
      indiceGanador = secciones.findIndex(s => s.premio === "Suerte para la próxima");
      nuevosGirosRestantes = 1;

      await pool.query('UPDATE folios SET giros_restantes = $1 WHERE id = $2', [nuevosGirosRestantes, folioReg.id]);

      return res.json({
        exito: true,
        indiceGanador: indiceGanador >= 0 ? indiceGanador : secciones.length - 1,
        resultado: secciones[indiceGanador >= 0 ? indiceGanador : secciones.length - 1],
        girosRestantes: nuevosGirosRestantes,
        esUltimoGiro: false,
        mensaje: "¡Cerca!. ¡Te queda tu último giro extra, presiona el botón!"
      });
    }
    else if (folioReg.tipo_giro_extra === 1 && folioReg.giros_restantes === 2) {
      indiceGanador = secciones.findIndex(s => s.premio === "1 Giro Extra");
      nuevosGirosRestantes = 1;

      await pool.query('UPDATE folios SET giros_restantes = $1 WHERE id = $2', [nuevosGirosRestantes, folioReg.id]);

      return res.json({
        exito: true,
        indiceGanador: indiceGanador >= 0 ? indiceGanador : secciones.length - 3,
        resultado: secciones[indiceGanador >= 0 ? indiceGanador : secciones.length - 3],
        girosRestantes: nuevosGirosRestantes,
        esUltimoGiro: false,
        mensaje: "¡Felicidades! Ganaste 1 Giro Extra. ¡Presiona el botón para girar de nuevo!"
      });
    }
    else {
      const premioAsignadoTexto = folioReg.premio_asignado;
      indiceGanador = secciones.findIndex(s => s.premio === premioAsignadoTexto);
      if (indiceGanador === -1) indiceGanador = secciones.length - 1;

      const resultado = secciones[indiceGanador];

      const fechaLocalObj = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Hermosillo" }));
      const dia = String(fechaLocalObj.getDate()).padStart(2, '0');
      const mes = String(fechaLocalObj.getMonth() + 1).padStart(2, '0');
      const anio = fechaLocalObj.getFullYear();
      
      let hora24 = fechaLocalObj.getHours();
      const minutos = String(fechaLocalObj.getMinutes()).padStart(2, '0');
      const segundos = String(fechaLocalObj.getSeconds()).padStart(2, '0');
      
      const ampm = hora24 >= 12 ? 'p. m.' : 'a. m.';
      let hora12 = hora24 % 12;
      hora12 = hora12 ? hora12 : 12;
      const horaStr = String(hora12).padStart(2, '0');

      const fechaHoraLocal = `${dia}/${mes}/${anio}, ${horaStr}:${minutos}:${segundos} ${ampm}`;

      await pool.query(
        'UPDATE folios SET usado = 1, giros_restantes = 0, premio_ganado = $1, fecha_uso = $2 WHERE id = $3',
        [resultado.premio, fechaHoraLocal, folioReg.id]
      );

      return res.json({
        exito: true,
        indiceGanador,
        resultado,
        girosRestantes: 0,
        esUltimoGiro: true,
        fechaUso: fechaHoraLocal,
        mensaje: resultado.esPremio 
          ? `¡Felicidades! Ganaste: ${resultado.premio}` 
          : "Gracias por participar. ¡Suerte para la próxima!"
      });
    }

  } catch (error) {
    console.error("Error al procesar el giro:", error);
    res.status(500).json({ error: "Error en el servidor." });
  }
});

app.get('/api/admin/folios', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM folios ORDER BY id ASC');
    res.json({ folios: result.rows });
  } catch (err) {
    res.status(500).json({ error: "Error al consultar folios." });
  }
});

app.post('/api/admin/folios', async (req, res) => {
  const { codigos } = req.body;
  if (!codigos || !Array.isArray(codigos) || codigos.length === 0) {
    return res.status(400).json({ error: "Proporciona una lista de folios válida." });
  }

  let agregados = 0;
  for (let c of codigos) {
    const limpio = c.trim().toUpperCase();
    if (limpio) {
      try {
        await pool.query('INSERT INTO folios (codigo, premio_asignado) VALUES ($1, $2)', [limpio, "Suerte para la próxima"]);
        agregados++;
      } catch (err) {}
    }
  }
  res.json({ exito: true, agregados });
});

app.post('/api/admin/generar-aleatorios', async (req, res) => {
  try {
    await pool.query('DELETE FROM folios');

    let codigosUnicos = new Set();
    while (codigosUnicos.size < 100) {
      codigosUnicos.add(generarCodigo5());
    }

    for (let codigo of codigosUnicos) {
      await pool.query(
        'INSERT INTO folios (codigo, premio_asignado, giros_restantes, tipo_giro_extra, etiqueta_par) VALUES ($1, $2, 1, 0, NULL)',
        [codigo, 'Sin asignar']
      );
    }

    res.json({ exito: true, creados: 100 });
  } catch (err) {
    console.error("Error al generar aleatorios:", err);
    res.status(500).json({ error: "Error al generar folios aleatorios." });
  }
});

app.post('/api/admin/generar-50-pares', async (req, res) => {
  try {
    await pool.query('DELETE FROM folios');

    const pares = generarPares50();
    let codigosUnicos = new Set();
    while (codigosUnicos.size < pares.length) {
      codigosUnicos.add(generarCodigo5());
    }

    const listaCodigos = Array.from(codigosUnicos);
    for (let i = 0; i < pares.length; i++) {
      await pool.query(
        'INSERT INTO folios (codigo, premio_asignado, giros_restantes, tipo_giro_extra, etiqueta_par) VALUES ($1, $2, 1, 0, $3)',
        [listaCodigos[i], 'Sin asignar', pares[i]]
      );
    }

    res.json({ exito: true, creados: pares.length, pares });
  } catch (err) {
    console.error("Error al generar 50 pares:", err);
    res.status(500).json({ error: "Error al generar los 50 pares." });
  }
});

app.post('/api/admin/asignar-premios', async (req, res) => {
  try {
    const result = await pool.query('SELECT id FROM folios ORDER BY id ASC');
    const folios = result.rows;
    if (folios.length === 0) {
      return res.status(400).json({ error: "Primero debes generar los códigos o pares." });
    }

    let premiosActivos;
    if (Array.isArray(req.body?.premios)) {
      premiosActivos = await guardarPremiosConfigActual(req.body.premios);
    } else {
      premiosActivos = await obtenerPremiosConfigActual();
    }

    let bolsaPremios = [];
    premiosActivos.forEach(p => {
      const cant = Math.max(0, parseInt(p.cantidad, 10) || 0);
      for (let i = 0; i < cant; i++) {
        bolsaPremios.push(p.premio);
      }
    });

    while (bolsaPremios.length < folios.length) {
      bolsaPremios.push("Suerte para la próxima");
    }

    for (let i = bolsaPremios.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bolsaPremios[i], bolsaPremios[j]] = [bolsaPremios[j], bolsaPremios[i]];
    }

    for (let i = 0; i < folios.length; i++) {
      const premioAsignado = bolsaPremios[i] || "Suerte para la próxima";
      await pool.query('UPDATE folios SET premio_asignado = $1 WHERE id = $2', [premioAsignado, folios[i].id]);
    }

    const seccionesActualizadas = construirSeccionesRuleta(premiosActivos);

    res.json({
      exito: true,
      mensaje: `Premios asignados a los ${folios.length} registros y ruleta actualizada correctamente.`,
      secciones: seccionesActualizadas,
      premios: premiosActivos
    });
  } catch (err) {
    console.error("Error al asignar premios:", err);
    res.status(500).json({ error: "Error al asignar premios." });
  }
});

app.post('/api/admin/asignar-giros-extra', async (req, res) => {
  try {
    const resultFolios = await pool.query('SELECT id FROM folios');
    const folios = resultFolios.rows;
    if (folios.length === 0) {
      return res.status(400).json({ error: "No hay folios registrados." });
    }

    await pool.query('UPDATE folios SET giros_restantes = 1, tipo_giro_extra = 0');

    let totalExtrasRepartir = 50;
    while (totalExtrasRepartir > 0) {
      const f = folios[Math.floor(Math.random() * folios.length)];
      const regResult = await pool.query('SELECT tipo_giro_extra FROM folios WHERE id = $1', [f.id]);
      
      if (regResult.rows.length > 0 && regResult.rows[0].tipo_giro_extra === 0) {
        const cuantoDar = Math.random() < 0.5 ? 1 : 2;
        const girosTotalesIniciales = cuantoDar === 2 ? 3 : 2;

        await pool.query(
          'UPDATE folios SET tipo_giro_extra = $1, giros_restantes = $2 WHERE id = $3',
          [cuantoDar, girosTotalesIniciales, f.id]
        );
        totalExtrasRepartir -= cuantoDar;
      }
    }

    res.json({ exito: true, mensaje: "¡Giros extras distribuidos con la secuencia exacta (Extra -> Suerte -> Premio)!" });
  } catch (err) {
    console.error("Error al asignar giros extra:", err);
    res.status(500).json({ error: "Error al asignar giros extra." });
  }
});

app.delete('/api/admin/folios/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM folios WHERE id = $1', [id]);
    res.json({ exito: true, mensaje: "Folio eliminado correctamente." });
  } catch (err) {
    res.status(500).json({ error: "Error al eliminar el folio." });
  }
});

app.delete('/api/admin/folios-todos', async (req, res) => {
  try {
    await pool.query('DELETE FROM folios');
    await pool.query('DELETE FROM configuracion_rifa WHERE id = 1');

    res.json({ exito: true, mensaje: "Se han eliminado todos los folios y la tabla de la rifa por completo." });
  } catch (err) {
    console.error("Error al vaciar tablas:", err);
    res.status(500).json({ error: "Error al eliminar todos los folios." });
  }
});