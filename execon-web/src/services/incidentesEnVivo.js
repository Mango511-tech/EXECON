import api from '../api/client';

// La barra superior y la vista de Incidentes usan los mismos datos: si ya hay una
// consulta en camino se comparte, y la última respuesta se conserva entre páginas.
let enCamino = null;
let ultima = { token: null, datos: null, hora: 0 };

export function consultarIncidentes() {
  if (!enCamino) {
    enCamino = api.get('/centro/incidentes')
      .then((res) => {
        const datos = res.data?.data;
        ultima = { token: sessionStorage.getItem('execon_token'), datos, hora: Date.now() };
        return datos;
      })
      .finally(() => { enCamino = null; });
  }
  return enCamino;
}

export function ultimosIncidentes() {
  return ultima.token && ultima.token === sessionStorage.getItem('execon_token') ? ultima : { datos: null, hora: 0 };
}
