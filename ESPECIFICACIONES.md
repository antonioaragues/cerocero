# cerocero — Especificaciones

Estado: prototipo personal, con intención de evolucionar a producto real.

## 1. Principios

1. **Distinguir, no prometer neutralidad.** El objetivo es que el lector distinga los hechos documentados, las declaraciones atribuidas y las cuestiones abiertas, reuniendo fuentes con perspectivas distintas.
2. **El LLM no decide qué es verdad.** El LLM extrae afirmaciones, las clasifica y redacta. El estado de cada afirmación lo determinan reglas explícitas a partir de las pruebas.
3. **Toda afirmación tiene una cita verificable.** Cada afirmación se vincula al fragmento literal de la fuente que la sustenta. Si el fragmento no aparece en el documento original, la afirmación se descarta.
4. **Cada afirmación se evalúa por separado.** Un mismo acontecimiento puede tener a la vez hechos confirmados y cuestiones abiertas.
5. **No se etiqueta a los medios.** No se clasifican las fuentes por ideología. Las diferencias de enfoque se muestran en cada afirmación en disputa, con las versiones atribuidas y enlazadas.

## 2. Lector y casos de uso

- **Ámbito.** Nacional cubre España. La portada incluye también actualidad internacional. Todo el contenido presentado al lector está redactado en español.
- **Uso principal.** El lector consulta la portada varias veces al día.
  - Primera visita: se pone al día con la selección del momento.
  - Visitas siguientes: identifica qué ha cambiado desde la última vez.
- **Plataforma.** Web adaptada a móvil (PWA) instalable. La app nativa queda para más adelante.

## 3. Modelo editorial

### 3.1 Niveles de prueba

| Nivel | Definición | Ejemplos |
|---|---|---|
| A · Primaria competente | Fuente con autoridad sobre el hecho concreto | BOE, operador sobre su propio servicio, juzgado sobre su resolución, INE sobre sus datos, cuentas oficiales verificadas (112, AEMET, InfoAdif) |
| B · Información propia | Medio o agencia que informa de primera mano | Corresponsal, «ha podido confirmar», documento al que ha tenido acceso |
| C · Reproducción | Reproduce a otro medio o cita fuentes anónimas | «Según fuentes consultadas», reescritura de un teletipo |
| D · Sin verificar | Rumor o cuenta no verificada | Redes sociales no oficiales, mensajes reenviados |

**Regla de competencia.** Un comunicado oficial documenta *lo que dice* la entidad. Solo documenta *el hecho* cuando la entidad tiene autoridad sobre él. Ejemplo: un aviso del operador confirma la suspensión del servicio. La causa que alegue queda como declaración atribuida.

**Regla de independencia.** Dos fuentes son independientes si no comparten origen: no reproducen el mismo teletipo, no se citan entre sí y no dependen de la misma fuente anónima.

### 3.2 Estados de una afirmación

| Estado | Condición | Presentación |
|---|---|---|
| Confirmada | Una prueba A competente, o dos B independientes | Se afirma |
| Atribuida | Una sola fuente (o solo fuentes de nivel C) | «Según X…» |
| En disputa | Versiones incompatibles entre fuentes | Cada versión atribuida y enlazada; se explica qué sigue abierto |
| Abierta | Pregunta relevante sin pruebas que la respondan | «Se desconoce…» |
| Desmentida | Una prueba A competente o dos B independientes la contradicen | Se indica el desmentido y su prueba |
| Corregida | Error de publicación propio | Marcada como corrección de la redacción, con explicación |

**Reglas de precedencia y extracción:**
- **Hecho frente a declaración.** El extractor separa hechos verificables de declaraciones u opiniones («X afirmó que…»). Que un portavoz pronuncie una frase puede estar confirmado, pero el contenido de su predicción o alegación queda como declaración atribuida y nunca se promueve a hecho confirmado por repetición en varios medios.
- **Conflictos entre pruebas.** Si dos pruebas creíbles se contradicen al mismo nivel (p. ej. A frente a A, o B frente a B), la afirmación pasa a *En disputa*. Si una prueba A competente contradice una afirmación que solo tenía nivel B o C, pasa a *Desmentida* indicando la prueba oficial.
- **Nivel D.** Las pruebas de nivel D nunca publican ni confirman afirmaciones por sí solas; solo pueden actuar como señal de radar temprano (§7).
- **Idiomas y verificación literal.** En fuentes internacionales (inglés, francés, alemán), `Prueba.fragmento_literal` se almacena en el **idioma original** del documento para que la comprobación determinista de subcadena funcione con exactitud, mientras que la `Afirmación` y la redacción final se generan en español.
- **Correcciones.** El estado *Corregida* se dispara ante un error propio del sistema o de redacción (manualmente desde panel/CLI de administración, o automáticamente si se revierte una afirmación ya publicada como *Confirmada* por fallo de extracción).

**Regla de titular.** El titular y el resumen solo afirman lo que está confirmado. Todo lo demás va atribuido de forma explícita.

**Noticias en desarrollo.** Un hecho puede publicarse en cuanto alcanza el estado «confirmada» o, atribuido, en cuanto existe una fuente identificable.

### 3.3 Acontecimiento

**Definición.** Un acontecimiento es un hecho concreto, con protagonistas, lugar y periodo identificables, sobre el que el lector se preguntaría «¿qué ha pasado con esto?».

- **Agrupación.** Cada documento nuevo se compara por similitud semántica con los acontecimientos activos de los últimos 3 días. Para los candidatos, el LLM decide, con una rúbrica fija, entre *mismo acontecimiento*, *relacionado* o *nuevo*.
- **División.** Se separa una parte cuando genera hechos propios (por ejemplo, la investigación judicial de un accidente).
- **Fusión.** Se unen dos acontecimientos cuando resultan ser el mismo.
- **Trazabilidad.** Las divisiones y fusiones quedan en la cronología de cada ficha.
- **Prototipo.** Un solo nivel (ficha) con enlaces «relacionado con». No hay agrupación por temas.

### 3.4 Novedad sustancial

Una novedad sustancial es un cambio en las afirmaciones de la ficha, no la llegada de un artículo nuevo.

**Cuenta como novedad:**
- Una afirmación nueva confirmada.
- Un cambio de estado: atribuida → confirmada, abierta → explicada, cualquiera → desmentida o corregida.
- Un cambio relevante en una cifra clave (víctimas, importes, plazos).
- Una declaración nueva de un protagonista.

**No cuenta:** la repetición en más medios, las reescrituras ni los detalles menores.

### 3.5 Importancia

**Principio.** La importancia no se mide por clics, interacción ni difusión en redes.

El LLM asigna una categoría a cada señal con una rúbrica fija y la puntuación se calcula con una fórmula determinista.

| Señal | Qué mide | Ejemplo alto / bajo |
|---|---|---|
| Impacto | A cuánta gente afecta y en qué: dinero, derechos, seguridad, servicios | Subida del IPC / cambio en el consejo de una empresa |
| Consecuencia | Si algo cambia de verdad. Los hechos pesan más que las declaraciones | Ley publicada en el BOE / cruce de reproches en una entrevista |
| Cobertura | Número de orígenes independientes (no de artículos) | 8 orígenes distintos / un solo medio |
| Utilidad inmediata | Si el lector tiene que hacer algo pronto | Aviso rojo de AEMET, huelga de Renfe mañana |
| Actividad | Novedades sustanciales recientes, con decaimiento temporal | Pierde la mitad cada ~12 h sin novedades |

**Penalizaciones.**
- Historias sin ninguna afirmación confirmada.
- Polémicas que solo son declaraciones, sin consecuencias.

**Transparencia (opcional).** Cada historia puede mostrar un «por qué está aquí» de una línea. Ejemplo: «Afecta a todos los usuarios de Cercanías · confirmado por Adif».

## 4. Experiencia

### 4.1 Portada

**Portada finita.** Al llegar al final, el lector sabe que está al día. No hay scroll infinito.

**Estructura y jerarquía:**
1. **Avisos**: historias de utilidad inmediata (meteorología, transporte, huelgas, emergencias). Solo aparece cuando los hay, en forma de cinta compacta bajo la cabecera para no desplazar la apertura hacia abajo. No se duplican como historia repetida en *Destacadas*.
2. **Desde tu última visita** (solo a quien vuelve): integrado en el rail lateral derecho junto a la historia principal en escritorio, y como barra desplegable de una sola línea en móvil.
3. **Destacadas**: entre 3 y 7, con resumen (no se rellena artificialmente en días tranquilos).
4. **También hoy**: hasta unas 15, en una línea cada una, sin fotos.
5. **«Estás al día»**: cierre de la portada con hora de edición y enlace a «Cómo se elabora».

**Reglas:**
- Lista única ordenada por importancia (§3.5), con temas mezclados.
- Máximo unas 20 historias.
- Solo entran las historias que superan un umbral de importancia.
- Una historia contada por un único medio y sin nada confirmado solo entra en portada si es de Nacional o Internacional y tiene a la vez impacto y consecuencia altos. Si no, se queda en su sección hasta que la respalde otro origen o una fuente oficial.

**Secciones.** Son filtros o pestañas, cada una con su propia lista ordenada por importancia.
- Prototipo: Nacional, Internacional, Economía, Tecnología, Ciencia (incluye salud, clima y medio ambiente) y Cultura.
- Cada acontecimiento tiene una sola sección principal.
- Cada edición garantiza a cada sección sus mejores historias, aunque no lleguen a la portada.
- Fuera de alcance: Deportes.
- Las noticias autonómicas entran en Nacional solo si su impacto lo justifica.

**Política de la lista (qué se ve y en qué orden):**
- **Lo importante.** Es la lista de portada, ordenada por importancia (§3.5) y con hasta unas 20 historias. Solo entran las que han tenido novedades en las últimas 24 horas. La rotación es automática: una historia sin novedades pierde peso hasta salir, y una nueva sube por su importancia, no por ser nueva.
- **Lo ya leído.** Una historia que el lector abrió en una visita anterior y que no ha cambiado desde entonces se pliega al final, en «Ya leídas». Si cambia, vuelve a su sitio marcada como *Actualizado*. Las historias aparecidas desde la última visita se marcan como *Nuevo*. Dentro de una misma visita la lista no se reordena; lo leído solo se atenúa.
- **El resto del día.** Debajo de «Estás al día» aparece todo lo demás con novedades en las últimas 24 horas que no está en la lista principal, incluidas las historias que han salido de ella, en orden cronológico inverso. La vista «Todo el día» reúne ambas listas por orden de hora.
- **Navegación.** La ficha conserva la misma cabecera y columna que la lista e incluye «Anterior / Siguiente» dentro de la lista de la que se viene. Al volver, se recupera la posición de lectura.

**Bloque «Desde tu última visita»:**
- Una frase por historia destacada con su novedad sustancial.
  - La novedad se calcula de forma determinista como diferencia entre el estado de las afirmaciones en la última visita y el actual. El LLM solo redacta la frase.
  - Si la última visita fue hace más de 48 horas, se muestra un resumen precalculado (p. ej. últimos 3 días / última semana) en lugar de la lista de cambios, evitando llamadas al LLM por visita.
  - En la primera visita se oculta y el espacio del rail lateral lo ocupan historias destacadas.
- **Identificación del lector.** Sin cuenta: la hora de la última visita global y las marcas de última lectura por ficha se guardan localmente en el dispositivo (`localStorage`). Se explican y se pueden borrar en la página «Privacidad» (§4.4).

### 4.2 Ficha de acontecimiento

La ficha se lee como una noticia de periódico. La verificación la acompaña, no la sustituye.

- **Cabecera**: botón de vuelta y sección (en texto discreto, sin pastillas), titular a ancho editorial, entradilla y firma («Redacción automática a partir de N fuentes», horas de publicación y actualización, enlace a «Cómo se elabora»).
- **Desde tu última visita**: nota discreta con una frase de novedad, si el lector ya la había visto.
- **Foto principal** con pie y crédito, si hay una con licencia.
- **Cuerpo**: redacción narrativa en párrafos (`<= 65ch`), en estilo periodístico.
  - Aplica las reglas de §3: lo confirmado se afirma, lo atribuido se atribuye en el texto («según…») y lo abierto se dice expresamente.
  - Las fuentes se enlazan donde se citan.
  - Las correcciones aparecen al final del texto, con hora y explicación.
- **«Qué está comprobado»**: columna lateral fija y desplazable (debajo del texto en móvil), separada por filete tipográfico sin cajas grises, con las afirmaciones agrupadas por estado (`Confirmado`, `Según`, `En disputa`, `Abierto`), prueba enlazada y fragmento literal verificable desplegable.
- **Cronología**: cada novedad sustancial con hora tabular y enlace a la prueba. Las correcciones se identifican como tales.
- **Fuentes**: agrupadas en oficiales, información propia y mismo teletipo, indicando cuántos orígenes independientes hay.

### 4.3 Diseño visual

- **Dirección**: periódico europeo contemporáneo de precisión. Papel mineral limpio (`#F9F9F7`), tinta carbón (`#121413`), grafito apagado (`#535855`), un único acento azul marino oscuro (`#19385A`) y carmesí (`#8C1D24`) reservado exclusivamente a *Avisos*. Sin cajas grises con borde grueso, sin adornos ni etiquetas decorativas.
- **Tipografía**: estrictamente dos familias: `Newsreader` (serifa editorial) para cabecera, titulares y cuerpo de la noticia; `IBM Plex Sans` (sin serifa con `tabular-nums`) para interfaz, horas y verificación. Escala disciplinada de 3 tamaños en el cuerpo (`24px`, `17px`, `14px`, nunca texto `< 13px`) más cabecera y `<h1>` principal. Etiquetas en minúsculas de frase (sin micro-etiquetas `ALL CAPS`).
- **Ritmo de columnas (escritorio → móvil)**:
  - **Escritorio** (lienzo de `1216px` con filetes de `1px` y doble filete bajo la cabecera): alternancia deliberada de bandas para dar ritmo editorial:
    1. **Apertura asimétrica (`~2fr | 1fr`)**: historia principal con titular grande y foto `16:9` a la izquierda; *Desde tu última visita* y segunda destacada equilibradas en el rail derecho.
    2. **Banda de 2 columnas (`1fr | 1fr`)**: destacadas con miniatura `4:3` a la derecha y filete central.
    3. **Banda a columna completa (sin foto)**: una historia sin imagen se presenta a todo ancho (titular a la izquierda, resumen a la derecha) como foco tipográfico deliberado.
    4. **«También hoy» en 2 columnas**: índice compacto con filete vertical central, sin fotos, seguido del colofón centrado **«Estás al día»** bajo filete doble.
  - **Móvil (PWA)**: toda la portada colapsa a una única columna limpia; *Desde tu última visita* se pliega en una línea expandible bajo la cinta de *Avisos* para mantener el titular principal y su foto por encima del pliegue.
- **Portada**: sin etiquetas de estado. Cada historia lleva solo una línea discreta («9 fuentes · 1 cuestión abierta» o «5 fuentes · 3 orígenes independientes»).
- **Ficha**: las etiquetas de estado (`Confirmado`, `Según`, `En disputa`, `Abierto`) aparecen solo en el panel «Qué está comprobado».
- **Origen de las fotos (prototipo)**: imagen destacada (`og:image`) que publica el medio en su noticia.
  - Se muestra desde la web del medio, sin guardar copia.
  - Crédito siempre visible («Foto: El País») y enlace a la noticia original.
  - Se prioriza la foto de una fuente con información propia antes que la de un medio que reproduce un teletipo.
  - El pie de foto sale del texto que publica el medio (pie o texto alternativo). El LLM no lo inventa ni lo deduce de la imagen. Si no hay texto, solo se muestra el crédito.
  - Solo vale para uso personal. Antes de abrir el producto al público hay que sustituirlo por fotos con licencia (§6).

### 4.4 Privacidad

- **Sin cuentas, cookies, analítica ni publicidad** para leer. La memoria de lectura (§4.1) solo vive en el dispositivo y no se envía al servidor.
- **Nada se carga de terceros** salvo las fotos de los medios mientras se usen (§4.3), siempre con `referrerpolicy="no-referrer"`. Las tipografías se sirven desde `public/fonts/`. Compartir no carga nada de las redes sociales.
- **Página «Privacidad»** (`#privacidad`), enlazada desde el pie de la portada y desde «Cómo se elabora». Explica qué se guarda en el dispositivo, qué recibe el servidor y qué ven terceros, muestra lo que recuerda el dispositivo y ofrece «Borrar mi historial de lectura».
- Cualquier función nueva que guarde datos o hable con terceros (cuentas de §11, avisos, «Mi ciudad») se explica en esa página antes de publicarse.

## 5. Modelo de datos (borrador)

- **Fuente**: medio, agencia, organismo o cuenta oficial verificada. Nivel por defecto, tipo, URL de ingesta, frecuencia (radar / estándar), `etag` / `last_modified`.
- **Documento**: pieza concreta (artículo, nota, aviso, publicación). Fuente, URL, fecha, idioma, texto bruto (clave en R2), origen detectado (p. ej. teletipo de EFE).
- **Acontecimiento**: titular, resumen, sección, estado (`activo`/`cerrado`), bandera `live_mode` con fecha de expiración/enfriamiento, puntuación de importancia, relaciones, historial de divisiones y fusiones.
- **Afirmación**: texto (en español), tipo (`hecho`/`declaracion`), acontecimiento, estado, historial de estados con fecha y hora.
- **Prueba**: afirmación, documento, fragmento literal (en idioma original), nivel (A–D), sentido (apoya/contradice), competencia.
- **Evento de cronología**: acontecimiento, hora, tipo (novedad, cambio de estado, corrección, división, fusión), prueba enlazada.
- **Edición (snapshot)**: marca temporal, JSON precalculado de portada, avisos y resumen de > 48 h.

## 6. Fuentes

Recogida por RSS, APIs públicas y canales públicos verificados, con una lista cerrada.

- **Agencias.** EFE y Europa Press (titulares y entradillas públicas). En internacional, lo que AP, AFP y Reuters publican en abierto.
- **Medios nacionales** (con variedad de línea editorial, sin etiquetar): El País, El Mundo, ABC, La Vanguardia, elDiario.es, El Confidencial, El Español, La Razón, Público, 20minutos, RTVE, Cadena SER, COPE.
  - *Nota sobre muros de pago (prototipo):* en medios con muro de pago se ingiere únicamente el contenido público (RSS, titular, entradilla y metadatos `og:*`). Cuando solo exista titular/entradilla sin atribución explícita, se evita sobredimensionar su independencia frente a teletipos.
- **Fuentes oficiales (nivel A).** BOE (API), La Moncloa (referencias del Consejo de Ministros), Congreso, notas de prensa de ministerios, Poder Judicial, INE, Banco de España, AEMET (API de avisos), DGT, Adif/Renfe, servicios 112.
- **Internacional.** Comisión Europea, ONU; BBC, The Guardian, Le Monde, DW.
- **Agregadores de tecnología.** Hacker News (portada, a partir de 100 puntos) y Techmeme. Cada entrada se trata como reproducción (nivel C) del artículo al que enlaza, cuyo medio es su origen: sirven para descubrir, nunca confirman por sí solos. Si el artículo es de un medio del catálogo, entra por el feed de ese medio.
- **Redes sociales (rol acotado):**
  - *Cuentas oficiales verificadas en Bluesky y canales públicos de Telegram* (112, AEMET, InfoAdif, Policía Nacional, Protección Civil): entran como **nivel A** por su baja latencia ante emergencias.
  - *Cuentas no oficiales (nivel D)*: excluidas de la publicación y verificación; en una fase posterior pueden usarse únicamente como señal de radar temprano para acelerar la consulta a fuentes A/B. X queda fuera del prototipo por el coste de su API.

### Consideraciones legales

Desde 2021 España reconoce a los editores de prensa un derecho sobre el uso en línea de sus contenidos, y el contenido de agencia se distribuye bajo licencia. En el prototipo:
- El texto mostrado es siempre redacción propia.
- No se reproducen párrafos de las fuentes. Las citas literales se usan para verificar internamente y, si se muestran, son breves.
- Siempre se enlaza al original.
- Las fotos son las de los medios, con crédito y enlace (§4.3). Esto es aceptable para uso personal, pero no para un producto público.

Antes de abrir el producto al público hay que hacer una revisión legal y conseguir fotos con licencia: fuentes oficiales, Wikimedia Commons o un servicio de agencia.

## 7. Proceso automático en tres velocidades

En lugar de ejecutar todo el sistema a una sola frecuencia fija, un disparador programado cada **2–3 minutos** coordina tres niveles de velocidad:

| Modo | Frecuencia | Alcance | Disparador y enfriamiento |
|---|---|---|---|
| **1. Radar rápido** (sin LLM) | Cada 2–3 min | Fuentes de alerta y pulso rápido: AEMET, 112, Adif/Renfe, RSS de agencias y cuentas oficiales en Bluesky/Telegram | Siempre activo. Usa `ETag`/`If-Modified-Since`; si no hay cambios termina en milisegundos |
| **2. Modo «En vivo / Crítico»** | Cada 3–5 min (acotado al evento) | Re-consulta solo fuentes oficiales, agencias y coberturas vinculadas al acontecimiento crítico, actualizando su ficha, cronología y *Avisos* | Se activa automáticamente ante una alerta grave de nivel A o si el radar detecta **≥ 3 orígenes independientes nuevos en < 15 min** sobre un hecho de alto impacto (atentado, accidente grave, apagón). Se desactiva solo tras 60–90 min sin novedades sustanciales. Las actualizaciones focalizadas gastan LLM y están desactivadas por defecto (`LIVE_UPDATES=1` las activa) |
| **3. Edición estándar** | A horas fijas en hora local: por defecto 7:00, 15:00 y 23:00 (Europe/Madrid) | Lista completa de fuentes (§6), agrupación, verificación y publicación de portada | Siempre activo. Horas y zona configurables (`EDITION_HOURS`, `EDITION_TIMEZONE`) |

### Etapas del pipeline (duradero e idempotente)

1. **Ingesta**: descarga condicional de documentos nuevos o modificados; texto bruto archivado en R2.
2. **Origen y teletipos (determinista)**: detección de firmas de agencia (`EFE`, `Europa Press`, `AFP`) y similitud léxica para clasificar reproducciones como nivel C.
3. **Extracción (LLM rápido, JSON estricto)**: extrae afirmaciones atómicas, tipo (`hecho`/`declaracion`), nivel sugerido y `fragmento_literal` en idioma original.
4. **Verificación literal (determinista, sin LLM)**: comprueba que cada `fragmento_literal` aparece en el documento original normalizado; si no existe, se descarta.
5. **Agrupación semántica**: embeddings contra los acontecimientos activos de los últimos 3 días; sobre los 3–5 candidatos cercanos, el LLM decide `mismo`, `relacionado` o `nuevo`.
6. **Motor de reglas (determinista, sin LLM)**: aplica §3.1–3.2 (estados y precedencia), detecta novedades sustanciales (§3.4) y calcula la importancia (§3.5).
7. **Redacción condicional (LLM)**: solo se redactan titular, cuerpo y frase de novedad en las fichas que tuvieron una novedad sustancial (evita reescrituras innecesarias y reduce el coste de tokens).
8. **Publicación**: guarda el histórico en D1 y publica los JSON precalculados de portada, secciones y fichas para lectura instantánea.

## 8. Arquitectura técnica (Cloudflare)

Arquitectura 100% *serverless* sobre **Cloudflare** (gestionada con la CLI oficial `cf`), separando radicalmente la lectura instantánea de la portada del procesado asíncrono:

```text
[Cron Trigger cada 2-3 min]
        │
        ├─► Radar rápido (Worker sin LLM: ETag sobre AEMET, 112, agencias, Bluesky/Telegram)
        │        └─ alerta A o convergencia rápida (≥3 orígenes/15 min) → activa live_mode en D1
        │
        ├─► Si existe evento en live_mode → Cloudflare Workflow focalizado (cada 3-5 min)
        │
        └─► A las horas de edición (7, 15 y 23 h) → Cloudflare Workflow de edición completa
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
  Cloudflare R2          Cloudflare D1       Vectorize + Workers AI
  (textos brutos y       (fuentes, hechos,   (embeddings y búsqueda
   snapshots JSON)        pruebas, crono.)    semántica ventana 3 d)
                                │
                          OpenRouter (vía AI Gateway opcional)
                          (extracción rápida + redacción selectiva)
                                │
                                ▼
             [Workers + Workers Static Assets + Workers Cache / KV]
             (PWA móvil/escritorio leyendo JSON precalculados en <30 ms)
```

- **Frontend PWA y API de lectura:** **Cloudflare Workers + Workers Static Assets**. Sirve la PWA y expone endpoints de solo lectura respaldados por **Workers Cache / KV** con snapshots JSON precalculados (`portada.json`, `seccion/<slug>.json`, `ficha/<id>.json`). Cero llamadas al LLM durante la visita del lector.
- **Orquestación duradera:** **Cloudflare Workflows** disparados desde **Cron Triggers**. Permite dividir cada etapa del pipeline en pasos con reintentos automáticos y sin chocar con límites cortos de tiempo de una petición HTTP.
- **Persistencia estructurada:** **Cloudflare D1** (SQLite gestionado) para el modelo de datos de §5 y el estado de `live_mode`.
- **Almacenamiento de documentos:** **Cloudflare R2** para conservar el texto original ingerido (auditoría de citas literales §1.3) y los snapshots históricos de edición.
- **Agrupación semántica:** **Workers AI** (modelo multilingüe `bge-m3` para embeddings, interno y dentro de la capa gratuita diaria) + **Cloudflare Vectorize** para consultar acontecimientos activos de los últimos 3 días.
- **Llamadas LLM vía OpenRouter (y AI Gateway opcional):** todas las etapas de extracción, agrupación, rúbrica de señales y redacción se invocan a través de **OpenRouter** con JSON Schema estricto (`require_parameters: true`), *fallbacks* nativos y una clave con techo mensual fijo. Permite asignar un modelo económico/rápido para extracción y otro de mayor calidad editorial en español para la redacción condicional (configurable por variables de entorno). Opcionalmente se puede enrutar a través de **Cloudflare AI Gateway** para caché y logs centralizados.
- **Panel privado de calibración y correcciones (opcional):** ruta `/admin` protegida con **Cloudflare Access** para auditar puntuaciones de §3.5, ver citas descartadas y registrar correcciones manuales (*Corregida*).
- **Consideraciones operativas:**
  - *Coste estimado:* plan Workers Paid (~5 USD/mes) cubre holgadamente Workers, Workflows, D1, R2, Vectorize y KV para uso personal; el único coste variable relevante es el LLM externo.
  - *Descarga de medios con anti-bot:* algunos diarios bloquean peticiones `fetch` desde IPs de centro de datos. Para RSS públicos, APIs oficiales, Bluesky y Telegram, Workers funciona directamente; si más adelante hiciera falta leer HTML completo de un medio con protección agresiva, se podrá aislar solo esa descarga (p. ej. con Browser Rendering o un *fetcher* dedicado).

## 9. Fuera del prototipo

- X (Twitter) como fuente (por coste de API) y publicación directa desde cuentas sociales no oficiales.
- App nativa.
- Cuentas de usuario y sincronización entre dispositivos. Excepción: la cuenta con correo para proponer y votar noticias (§11).
- Agrupación por temas.
- Personalización (por ejemplo, por comunidad autónoma).
- Sección de Deportes.

## 10. Pendiente de concretar

- **Calibración de la importancia.** Fijar cuánto pesa cada señal de §3.5 y la puntuación mínima para entrar en portada. Se ajustará con noticias reales: el sistema propone el orden de varios días y se compara con el criterio propio.
- **Modelos (configuración inicial, vía OpenRouter):** extracción/rúbrica con `deepseek/deepseek-v4.1-flash-1017` (respaldo `openai/gpt-5-mini`) y redacción condicional con `anthropic/claude-sonnet-5.5` (respaldo `google/gemini-3-flash-preview`). Pendiente fijar el techo de coste mensual en la clave de OpenRouter.
- **Alcance geográfico de «Avisos».** Definir qué umbral entra en la cinta superior sin personalización regional (p. ej. avisos rojos de AEMET en cualquier provincia + incidencias ferroviarias/estatales de alto impacto).
- **Nombre del producto.**

## 11. Propuestas de los lectores

Estado: especificada, sin implementar. Las cifras marcadas como *valor inicial* se ajustarán con el uso.

### 11.1 Qué es

Un lector con cuenta propone una noticia mediante un enlace: un artículo de un medio, una publicación en redes o un documento oficial. Otros lectores con cuenta la votan. Si en las **2 ediciones siguientes** no llega a la portada, se descarta.

**Encaje con el método:**

- Una propuesta es una **señal de nivel D** (§3.1). Nunca se publica por sí sola, nunca confirma una afirmación y nunca cuenta como origen.
- Una propuesta llega a la portada solo si las **fuentes del catálogo** documentan el acontecimiento y este alcanza la importancia necesaria por las mismas señales que el resto (§3.5).
- **Los votos solo priorizan la investigación**: deciden qué propuestas se investigan antes en cada edición. No suman a la importancia ni se muestran en la portada ni en las fichas.
- Lo que aporta una propuesta es **descubrir antes**: vincula al lector con un acontecimiento que el catálogo quizá aún no ha agrupado o que habría quedado por debajo del corte de investigación.

### 11.2 Ciclo de vida

| Estado | Cuándo | Lo ve |
|---|---|---|
| **Recibida** | Al enviarla, mientras pasan los filtros automáticos (§11.6) | Su autor |
| **Abierta** | Ha pasado los filtros. Se puede votar | Todos, en la página «Propuestas» |
| **En portada** | El acontecimiento al que se vinculó aparece en cualquier lista publicada (Lo importante o una sección) | Todos, con enlace a la ficha |
| **Descartada** | Tras 2 ediciones completas sin llegar a la portada, o por un filtro | Solo su autor, con el motivo |
| **Retirada** | Por moderación (§11.6) | Solo su autor, con el motivo |

**Al recibirla:**

- Si la URL ya es un documento del catálogo, no se crea propuesta: se responde «Ya la tenemos» con enlace a la ficha, si existe.
- Si otra propuesta abierta tiene la misma URL canónica, o se vincula al mismo acontecimiento, se suma como voto a la existente.
- Se descarga la página propuesta (§11.7) para obtener su titular, medio y fecha. Si no se puede descargar, como pasa en muchas redes sociales, el lector escribe el titular, con un máximo de 140 caracteres.

**En cada edición completa:**

1. Se toman las propuestas abiertas ordenadas por votos y, a igualdad, por antigüedad. Las **10 primeras** (*valor inicial*) se investigan en esa edición.
2. **Investigar** es agrupar el documento propuesto (§3.3) contra los acontecimientos activos y contra los documentos del catálogo de las últimas 48 horas. Usa embeddings y la decisión de agrupación del LLM, sin extracción de afirmaciones porque el nivel D no las usa. No hay búsqueda abierta en la web: la lista de fuentes sigue siendo cerrada (§6).
3. Si se vincula a un acontecimiento, la propuesta queda enlazada a él. Si no, sigue abierta.
4. Al publicar la edición, las propuestas cuyo acontecimiento está en una lista pasan a **En portada**. Las demás suman una edición. Al llegar a 2 se **descartan**.

**Motivos de descarte**, calculados a partir del estado del pipeline:

- «Ninguna fuente del catálogo ha publicado sobre esto todavía».
- «Las fuentes lo recogen, pero no ha tenido importancia suficiente para la portada».
- «No es una noticia de actualidad», según el filtro de §11.6.
- «Duplicada de otra propuesta», que suma el voto a la otra.

Una propuesta descartada no vuelve a abrirse. Si el acontecimiento llega más tarde a la portada, la ficha de «Mis propuestas» lo indica con un enlace, sin cambiar el estado.

### 11.3 Votos

- **Un voto por cuenta y propuesta**, que se puede retirar. No hay votos negativos.
- Proponer cuenta como voto a la propia propuesta.
- El número de votos se muestra **solo en la página «Propuestas»**.
- **Límites por cuenta** (*valores iniciales*): 5 propuestas al día y 50 votos al día.

### 11.4 Página «Propuestas»

- Está separada de la portada. Se enlaza desde el pie y desde «Cómo se elabora», no desde la navegación de secciones.
- Cada propuesta abierta muestra:
  - el titular original de la página propuesta;
  - el medio o dominio, enlazado al original;
  - la hora y el número de votos;
  - la marca **«Sin verificar · propuesta por lectores»**.
- Sin texto redactado por cerocero, sin imagen y sin nombre del autor: las propuestas son anónimas en público.
- Orden: votos y, a igualdad, la más reciente.
- Las propuestas en portada se muestran durante 24 horas con enlace a la ficha. Las descartadas y retiradas desaparecen de la lista pública.
- **«Mis propuestas»**, visible solo para su autor: estado, motivo de descarte o retirada y enlace a la ficha cuando la hay.
- En la ficha de un acontecimiento que llegó por una propuesta puede aparecer una nota en la cronología: «Un lector lo propuso a las 10:42». No dice quién ni cuántos votos tuvo.

### 11.5 Cuentas

- **La cuenta solo sirve para proponer y votar.** Leer cerocero sigue sin cuenta. El contador de pendientes y la memoria de lectura siguen en el dispositivo (§4.1).
- **Alta y acceso por enlace mágico** al correo. Sin contraseñas ni nombre de usuario.
- **Datos:** correo, fecha de alta, propuestas, votos y la última fecha de acceso. Nada más: ni nombre ni perfil público.
- **Sesión:** cookie `HttpOnly`, `Secure`, `SameSite=Lax`, solo para la sesión. Es estrictamente necesaria para el servicio pedido y no requiere consentimiento, pero se explica en la página de Privacidad.
- **Base legal (RGPD):** ejecución del servicio que el lector solicita (art. 6.1.b). Hace falta una página de Privacidad con responsable, finalidad, conservación y derechos.
- **Derechos:**
  - Borrar la cuenta desde «Mis propuestas»: se borran el correo y los votos, y sus propuestas abiertas se retiran.
  - Exportar sus datos en JSON.
- **Conservación:** las cuentas sin acceso en 24 meses se borran tras un aviso por correo (*valor inicial*).
- **Avisos por correo, opcionales y desactivados por defecto:** cuando una propuesta propia entra en portada o se descarta.

### 11.6 Abuso y moderación

**Filtros automáticos al recibir**, antes de que la propuesta sea visible:

- Prueba antibots en el alta de la cuenta y al proponer, con un proveedor intercambiable.
- URL `http(s)` válida. Se rechazan acortadores, IPs y dominios de una lista de bloqueo, y las URL descartadas en los últimos 7 días.
- Clasificación con un modelo barato (salida JSON estricta):
  - si es actualidad o no (rechaza tiendas, promociones, contenido antiguo);
  - si contiene contenido ilegal, de odio o sexual explícito (rechaza y marca para revisión).

**Denuncias:**

- Cualquier lector con cuenta puede **denunciar** una propuesta abierta.
- Con 3 denuncias de cuentas distintas (*valor inicial*), la propuesta se oculta hasta revisión.
- **Revisión manual** desde el panel o la CLI de administración: retirar con motivo, restaurar, bloquear una cuenta o un dominio.

**Reglamento de Servicios Digitales (DSA).** Las propuestas son contenido alojado de terceros. Hace falta:

- un mecanismo de notificación y acción;
- una explicación del motivo al autor de una propuesta retirada;
- un punto de contacto publicado;
- unas condiciones de uso que digan qué se puede proponer.

**Cuentas abusivas.** Una cuenta con varias retiradas por moderación queda bloqueada para proponer y votar.

### 11.7 Arquitectura

- **Tablas:**
  - `accounts` (correo, fechas, estado);
  - `login_tokens` (un solo uso, 15 minutos);
  - `proposals` (URL canónica, titular, dominio, estado, motivo, ediciones vistas, acontecimiento vinculado);
  - `proposal_votes` (clave única cuenta + propuesta);
  - `proposal_reports`.
- **API:**
  - `POST /api/auth/link` y `GET /api/auth/callback`;
  - `GET /api/proposals` (pública, cacheada 60 s);
  - `POST /api/proposals`;
  - `PUT` y `DELETE /api/proposals/:id/vote`;
  - `POST /api/proposals/:id/report`;
  - `GET`, `DELETE` y exportación en `/api/me`.
- **Pipeline:** una etapa nueva en la edición completa, entre la agrupación y las reglas: «Investigar propuestas» (§11.2). Otra después de publicar: «Actualizar propuestas».
- **Descarga de la página propuesta** al recibirla:
  - solo `http(s)`;
  - resolviendo la IP de destino y rechazando direcciones privadas, para evitar SSRF;
  - como mucho 3 redirecciones, 10 s y 2 MB;
  - solo HTML;
  - se guardan titular (`og:title` o `<title>`), medio (`og:site_name` o dominio), fecha y texto para la agrupación.
- **Puertos nuevos**, en la línea de los actuales:
  - `EmailSender` para enlaces mágicos y avisos;
  - `BotCheck` para la prueba antibots.
- **Coste:** investigar una propuesta es un embedding y, como mucho, una decisión de agrupación. El filtro de actualidad es una llamada a un modelo barato. Con 10 propuestas por edición, el coste de LLM es despreciable frente a la redacción.

### 11.8 Fuera de esta fase

- Comentarios, perfiles públicos y votos negativos.
- Propuestas sin enlace, solo con texto.
- Que los votos influyan en la importancia o en el orden de la portada.
- Notificaciones push.
