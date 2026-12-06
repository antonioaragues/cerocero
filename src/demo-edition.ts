import type { EditionDayItem, EditionSnapshot, EditionStoryView, SectionLabel } from "./types.ts";

/** Hour «HH:MM» of the demo day (26-11-2026, Madrid, UTC+1) as ISO. */
function demoIso(hhmm: string): string {
  return new Date(`2026-11-26T${hhmm}:00+01:00`).toISOString();
}

/** The five full stories of the demo (ficha with body, claims, timeline and sources). */
const BASE_EDITION: Omit<EditionSnapshot, "compact"> = {
  editionId: "demo-2026-11-26-2000",
  publishedAtIso: "2026-11-26T19:00:00.000Z",
  editionTime: "20:00",
  editionDate: "Jueves, 26 de noviembre",
  totalSources: 24,
  isDemoData: true,

  sinceLastVisit: {
    recentLabel: "Desde las 15:00",
    recentChanges: [
      {
        storyId: "reforma-cercanias",
        text: "Reforma ferroviaria: el Congreso aprobó el texto definitivo y Adif publicó el calendario de informes mensuales.",
      },
      {
        storyId: "ipc-noviembre",
        text: "IPC de noviembre: el INE confirmó el dato adelantado del 2,4% interanual tras el descenso de la electricidad.",
      },
      {
        storyId: "ue-plataformas",
        text: "Comisión Europea: Bruselas fijó un plazo de 60 días para que las plataformas entreguen documentación técnica.",
      },
    ],
    longGapLabel: "Últimos 3 días",
    longGapSummary:
      "En los últimos tres días, el Congreso aprobó la reforma ferroviaria que obliga a publicar incidencias de Cercanías, el INE confirmó que la inflación se moderó al 2,4% en noviembre y la Comisión Europea abrió una investigación formal sobre el acceso a datos de grandes plataformas digitales. En el ámbito sanitario, el Ministerio y las comunidades cerraron el calendario común de vacunación para 2027.",
  },

  alerts: [
    {
      storyId: "reforma-cercanias",
      title: "AEMET mantiene el aviso rojo por lluvias intensas en el litoral de Valencia hasta las 22:00",
      shortTitle: "AEMET: aviso rojo por lluvias en Valencia hasta las 22:00",
      shortSource: "AEMET",
      meta: "Confirmado por AEMET y 112 Comunitat Valenciana · Actualizado 19:40",
    },
    {
      storyId: "reforma-cercanias",
      title: "Renfe aplica servicios mínimos del 75% en Cercanías Madrid durante el paro parcial de mañana",
      shortTitle: "Renfe: servicios mínimos del 75% mañana en Cercanías Madrid",
      shortSource: "Adif y Renfe",
      meta: "Confirmado por el Ministerio de Transportes y Renfe · Vigente de 06:00 a 09:00",
    },
  ],

  featured: [
    {
      id: "reforma-cercanias",
      section: "Nacional",
      isLead: true,
      headline:
        "El Congreso aprueba la reforma ferroviaria y obliga a Adif a publicar datos mensuales de incidencias",
      summary:
        "La norma exige desglosar retrasos, cancelaciones y causas técnicas por línea a partir de marzo. El Ministerio sostiene que reducirá las averías en un 30%, mientras los sindicatos cuestionan el presupuesto asignado.",
      meta: "9 fuentes · 1 cuestión abierta",
      whyHere: "En portada: afecta a todos los usuarios de Cercanías y Rodalies · aprobado en el Congreso",
      image: "assets/cercanias-lead.jpg",
      imageAlt: "Tren de Cercanías llegando a una estación ferroviaria cubierta bajo luz de mañana nublada",
      caption: "Andén de la red de Cercanías durante la hora punta de la mañana.",
      credit: "RTVE",
      creditUrl: "https://www.rtve.es",
      publishedAt: "09:15",
      updatedAt: "18:30",
      sourcesCount: 9,
      independentOrigins: 5,
      storyUpdateSinceVisit:
        "Desde tu última lectura a las 15:00, el pleno aprobó la ley con 194 votos a favor y Adif confirmó que el primer informe se publicará el 15 de marzo.",
      body: [
        "El pleno del Congreso de los Diputados aprobó este jueves la reforma de la Ley del Sector Ferroviario con 194 votos a favor, 138 en contra y 14 abstenciones, según el registro oficial de votaciones de la Cámara.",
        "El texto obliga a Adif y a los operadores de servicio público a publicar mensualmente un informe abierto con el porcentaje de puntualidad, las supresiones y el tiempo medio de incidencia desglosado por cada núcleo de Cercanías y Rodalies. La obligación entrará en vigor el 15 de marzo tras su publicación en el Boletín Oficial del Estado.",
        "Según el Ministerio de Transportes, el paquete técnico vinculado a la reforma permitirá reducir las incidencias en infraestructura en un 30% durante los próximos dos años. Los comités sindicales de Adif y Renfe, citados por El País y Cadena SER, consideran insuficiente la dotación prevista para renovar subestaciones eléctricas en Madrid y Cataluña.",
        "El operador ferroviario confirmó en un comunicado que ya trabaja en el formato de datos abiertos, pero atribuyó la mayoría de los retrasos registrados en el último trimestre a obras de ampliación en curso. Esta relación causal no está respaldada por un informe independiente.",
        "Aún se desconoce qué organismo auditará la veracidad de los informes mensuales en caso de discrepancia entre Adif y las operadoras autonómicas, un punto que el Gobierno remitió a un desarrollo reglamentario posterior.",
      ],
      correction: {
        time: "16:20",
        text: "Una versión anterior indicó que la obligación de publicar datos entraría en vigor el 1 de marzo. El texto definitivo aprobado en el pleno fija la fecha en el 15 de marzo.",
      },
      claims: {
        confirmado: [
          {
            text: "El Congreso aprobó la reforma ferroviaria con 194 votos a favor, 138 en contra y 14 abstenciones.",
            proofLabel: "Congreso de los Diputados (nivel A)",
            proofUrl: "https://www.congreso.es",
            quote:
              "Votación de conjunto del Proyecto de Ley de reforma del sector ferroviario: 194 síes, 138 noes, 14 abstenciones.",
          },
          {
            text: "Adif deberá publicar informes mensuales por línea con puntualidad y cancelaciones desde el 15 de marzo.",
            proofLabel: "Texto aprobado y nota de Adif (nivel A)",
            proofUrl: "https://www.adif.es",
            quote:
              "El administrador publicará con periodicidad mensual los indicadores de puntualidad y supresiones por núcleo a partir del 15 de marzo.",
          },
        ],
        segun: [
          {
            text: "Según el Ministerio de Transportes, las medidas técnicas reducirán las averías un 30% en dos años.",
            proofLabel: "Nota de prensa de Transportes",
            proofUrl: "https://www.transportes.gob.es",
            quote:
              "Estimamos una reducción cercana al 30% en las incidencias de infraestructura en un horizonte de veinticuatro meses.",
          },
          {
            text: "Según Adif, la mayoría de los retrasos recientes se deben a obras de ampliación en curso.",
            proofLabel: "Comunicado de Adif (declaración atribuida)",
            proofUrl: "https://www.adif.es",
            quote:
              "El grueso de las demoras registradas en el último trimestre responde a los trabajos de modernización simultáneos.",
          },
        ],
        enDisputa: [
          {
            text: "Suficiencia del presupuesto de mantenimiento: Transportes defiende la partida actual; sindicatos citados por El País y SER sostienen que no cubre la renovación eléctrica.",
            proofLabel: "Transportes · El País · Cadena SER",
            proofUrl: "https://elpais.com",
            quote:
              "Los representantes sindicales advierten de que la partida para subestaciones queda por debajo de lo acordado en mesa técnica.",
          },
        ],
        abierto: [
          {
            text: "Se desconoce qué organismo auditará los informes cuando existan discrepancias entre Adif y las operadoras.",
            proofLabel: "Pendiente de reglamento posterior",
            proofUrl: "https://www.congreso.es",
            quote:
              "El procedimiento de auditoría independiente se determinará reglamentariamente en el plazo de seis meses.",
          },
        ],
      },
      timeline: [
        {
          time: "18:30",
          text: "Adif confirma que el primer boletín de datos abiertos se publicará el 15 de marzo.",
          proof: "Comunicado oficial de Adif",
        },
        {
          time: "16:20",
          isCorrection: true,
          text: "Corrección de la redacción: ajustada la fecha de entrada en vigor del 1 al 15 de marzo según la enmienda transaccional.",
          proof: "Diario de Sesiones del Congreso",
        },
        {
          time: "14:10",
          text: "El pleno del Congreso aprueba la reforma con 194 votos a favor.",
          proof: "Registro de votaciones del Congreso",
        },
        {
          time: "09:15",
          text: "Comienza el debate final con discrepancias entre grupos y sindicatos sobre el presupuesto de subestaciones.",
          proof: "RTVE · El País · Cadena SER",
        },
      ],
      sources: {
        oficiales: [
          {
            name: "Congreso de los Diputados",
            detail: "Registro de votación y texto aprobado",
            url: "https://www.congreso.es",
          },
          { name: "Adif", detail: "Comunicado sobre calendario de publicación", url: "https://www.adif.es" },
          {
            name: "Ministerio de Transportes",
            detail: "Nota de prensa de evaluación técnica",
            url: "https://www.transportes.gob.es",
          },
        ],
        propia: [
          { name: "RTVE", detail: "Crónica parlamentaria y fotografía", url: "https://www.rtve.es" },
          { name: "El País", detail: "Información propia sobre postura sindical", url: "https://elpais.com" },
          { name: "Cadena SER", detail: "Declaraciones de comités de empresa", url: "https://cadenaser.com" },
        ],
        teletipo: [
          { name: "20minutos", detail: "Teletipo de EFE", url: "https://www.20minutos.es" },
          { name: "La Vanguardia", detail: "Teletipo de EFE", url: "https://www.lavanguardia.com" },
          { name: "ABC", detail: "Teletipo de Europa Press", url: "https://www.abc.es" },
        ],
      },
      related: [],
    },
    {
      id: "ipc-noviembre",
      section: "Economía",
      isLead: false,
      headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad",
      summary:
        "El dato adelantado del INE recorta cuatro décimas respecto a octubre. La subyacente sigue en el 2,6% y el desglose de alimentos saldrá el 12 de diciembre.",
      meta: "7 fuentes · 1 cuestión abierta",
      image: "assets/ipc-mercado.jpg",
      imageAlt: "Puesto de mercado municipal español con fruta y verdura fresca bajo luz natural",
      caption: "Mercado municipal en Madrid esta mañana.",
      credit: "elDiario.es",
      creditUrl: "https://www.eldiario.es",
      publishedAt: "09:05",
      updatedAt: "16:15",
      sourcesCount: 7,
      independentOrigins: 4,
      storyUpdateSinceVisit:
        "Desde las 15:00, el Ministerio de Economía publicó su valoración del dato y dos casas de análisis revisaron sus previsiones de cierre anual.",
      body: [
        "La tasa interanual del Índice de Precios de Consumo (IPC) se situó en el 2,4% en noviembre, cuatro décimas por debajo del registro de octubre, según el dato adelantado publicado este jueves por el Instituto Nacional de Estadística (INE).",
        "El organismo estadístico atribuye el descenso principalmente a la bajada de los precios de la electricidad frente a la subida registrada en noviembre del año anterior, así como a la menor presión de los carburantes.",
        "La inflación subyacente, que excluye alimentos no elaborados y productos energéticos, permaneció estable en el 2,6% interanual. Según el Ministerio de Economía, la moderación favorece la recuperación del poder adquisitivo de los hogares, mientras la patronal CEOE señaló en una nota que los costes laborales y de servicios siguen tensionados.",
        "Aún no se conoce la evolución detallada de la cesta de alimentos frescos ni de los alquileres en el mes de noviembre, datos que el INE publicará en su estadística definitiva el 12 de diciembre.",
      ],
      claims: {
        confirmado: [
          {
            text: "El IPC adelantado de noviembre bajó cuatro décimas hasta el 2,4% interanual.",
            proofLabel: "INE (nivel A)",
            proofUrl: "https://www.ine.es",
            quote:
              "La variación anual estimada del IPC en noviembre es del 2,4%, cuatro décimas inferior a la registrada en el mes anterior.",
          },
          {
            text: "La tasa anual de inflación subyacente se mantiene en el 2,6%.",
            proofLabel: "INE (nivel A)",
            proofUrl: "https://www.ine.es",
            quote: "La tasa de variación anual estimada de la inflación subyacente se sitúa en el 2,6%.",
          },
        ],
        segun: [
          {
            text: "Según Economía, la desaceleración consolida la ganancia de poder adquisitivo en el cuarto trimestre.",
            proofLabel: "Nota del Ministerio de Economía",
            proofUrl: "https://www.mineco.gob.es",
            quote:
              "El dato confirma la senda de moderación y permite seguir recuperando poder adquisitivo.",
          },
        ],
        enDisputa: [
          {
            text: "Persistencia de la inflación en servicios: Economía prevé una caída gradual en 2027, mientras CEOE advierte de presiones persistentes en costes.",
            proofLabel: "Economía · CEOE",
            proofUrl: "https://www.ceoe.es",
            quote:
              "La persistencia de la subyacente refleja tensiones de costes todavía presentes en el sector servicios.",
          },
        ],
        abierto: [
          {
            text: "Se desconoce el comportamiento detallado de los alimentos frescos hasta la publicación definitiva del 12 de diciembre.",
            proofLabel: "Calendario estadístico del INE",
            proofUrl: "https://www.ine.es",
            quote: "Los datos definitivos y el desglose por subclases se difundirán el 12 de diciembre.",
          },
        ],
      },
      timeline: [
        {
          time: "16:15",
          text: "CEOE publica su valoración señalando la resistencia de la tasa subyacente.",
          proof: "Nota de prensa de CEOE",
        },
        {
          time: "09:05",
          text: "El INE difunde el indicador adelantado de noviembre con una caída de cuatro décimas.",
          proof: "Nota estadística del INE",
        },
      ],
      sources: {
        oficiales: [
          { name: "INE", detail: "Indicador adelantado del IPC de noviembre", url: "https://www.ine.es" },
          {
            name: "Ministerio de Economía",
            detail: "Valoración oficial del indicador",
            url: "https://www.mineco.gob.es",
          },
        ],
        propia: [
          { name: "elDiario.es", detail: "Análisis de evolución energética y foto", url: "https://www.eldiario.es" },
          { name: "El Confidencial", detail: "Reacciones de analistas y patronal", url: "https://www.elconfidencial.com" },
        ],
        teletipo: [
          { name: "El Mundo", detail: "Teletipo de Europa Press", url: "https://www.elmundo.es" },
          { name: "La Razón", detail: "Teletipo de EFE", url: "https://www.larazon.es" },
          { name: "COPE", detail: "Teletipo de EFE", url: "https://www.cope.es" },
        ],
      },
      related: [
        {
          id: "banco-espana-pib",
          headline: "El Banco de España eleva tres décimas su previsión de crecimiento para este ejercicio",
        },
      ],
    },
    {
      id: "ue-plataformas",
      section: "Internacional",
      isLead: false,
      headline: "La Comisión Europea abre una investigación sobre el acceso a datos para investigadores",
      summary:
        "Bruselas examina si tres grandes plataformas incumplen las obligaciones de transparencia de la Ley de Servicios Digitales y les concede 60 días para responder.",
      meta: "8 fuentes · 1 cuestión en disputa",
      image: "assets/bruselas-ue.jpg",
      imageAlt: "Fachada acristalada de sede institucional europea en Bruselas bajo cielo nublado",
      caption: "Edificio institucional de la Comisión Europea en Bruselas.",
      credit: "DW",
      creditUrl: "https://www.dw.com",
      publishedAt: "11:20",
      updatedAt: "17:45",
      sourcesCount: 8,
      independentOrigins: 5,
      storyUpdateSinceVisit:
        "A las 17:45, Bruselas publicó el plazo formal de 60 días para recibir las alegaciones técnicas de las compañías.",
      body: [
        "La Comisión Europea anunció este jueves la apertura de un procedimiento formal en el marco de la Ley de Servicios Digitales (DSA) para evaluar si tres grandes plataformas restringen indebidamente el acceso de investigadores acreditados a datos públicos.",
        "El expediente otorga un plazo de 60 días para remitir documentación técnica sobre las interfaces de consulta y los criterios de rechazo aplicados durante el último año, según el comunicado oficial de la Dirección General de Redes de Comunicación.",
        "Portavoces de dos de las compañías afectadas, consultados por BBC y Le Monde, aseguraron que sus restricciones responden a exigencias de privacidad del Reglamento General de Protección de Datos y rechazaron que obstaculicen la investigación académica.",
        "La apertura de la investigación no prejuzga el resultado ni fija por el momento una sanción económica, cuyo importe máximo en caso de infracción confirmada puede alcanzar el 6% de la facturación anual mundial.",
      ],
      claims: {
        confirmado: [
          {
            text: "La Comisión Europea abrió un procedimiento formal bajo la DSA con un plazo de 60 días para presentar documentación.",
            proofLabel: "Comisión Europea (nivel A)",
            proofUrl: "https://ec.europa.eu",
            quote:
              "The Commission has opened formal proceedings under the Digital Services Act and requested technical documentation within 60 days.",
          },
        ],
        segun: [
          {
            text: "Según portavoces de las compañías consultados por BBC y Le Monde, los límites buscan cumplir con la normativa europea de privacidad.",
            proofLabel: "BBC · Le Monde",
            proofUrl: "https://www.bbc.com",
            quote:
              "Company spokespeople said access limits were necessary to safeguard user privacy under EU data protection rules.",
          },
        ],
        enDisputa: [
          {
            text: "Compatibilidad entre privacidad y acceso académico: Bruselas sostiene que existen vías técnicas conformes con el RGPD; las plataformas alegan riesgo de reidentificación.",
            proofLabel: "Comisión Europea · Le Monde",
            proofUrl: "https://www.lemonde.fr",
            quote:
              "Les plateformes invoquent un risque de réidentification que la Commission juge maîtrisable par des protocoles d'accès sécurisés.",
          },
        ],
        abierto: [
          {
            text: "Se desconoce si el expediente derivará en compromisos vinculantes o en una multa formal.",
            proofLabel: "Procedimiento en fase inicial",
            proofUrl: "https://ec.europa.eu",
            quote: "The opening of formal proceedings does not prejudge its outcome.",
          },
        ],
      },
      timeline: [
        {
          time: "17:45",
          text: "Bruselas detalla el plazo de 60 días y los requisitos de entrega documental.",
          proof: "Nota oficial de la Comisión Europea",
        },
        {
          time: "11:20",
          text: "La Comisión anuncia la apertura del expediente formal bajo la Ley de Servicios Digitales.",
          proof: "Comisión Europea · DW · BBC",
        },
      ],
      sources: {
        oficiales: [
          {
            name: "Comisión Europea",
            detail: "Comunicado de apertura de procedimiento DSA",
            url: "https://ec.europa.eu",
          },
        ],
        propia: [
          { name: "BBC", detail: "Respuesta de las plataformas", url: "https://www.bbc.com" },
          { name: "Le Monde", detail: "Corresponsalía en Bruselas", url: "https://www.lemonde.fr" },
          { name: "DW", detail: "Crónica comunitaria y fotografía", url: "https://www.dw.com" },
          { name: "The Guardian", detail: "Reacciones de centros de investigación", url: "https://www.theguardian.com" },
        ],
        teletipo: [
          { name: "El Español", detail: "Teletipo de AFP", url: "https://www.elespanol.com" },
          { name: "Público", detail: "Teletipo de EFE", url: "https://www.publico.es" },
          { name: "20minutos", detail: "Teletipo de EFE", url: "https://www.20minutos.es" },
        ],
      },
      related: [],
    },
    {
      id: "calendario-vacunas",
      section: "Nacional",
      isLead: false,
      headline: "Sanidad y las comunidades aprueban el calendario común de vacunación para 2027",
      summary:
        "El Consejo Interterritorial acuerda unificar la pauta pediátrica en todo el país y ampliar la cobertura del virus respiratorio sincitial en adultos mayores de 70 años.",
      meta: "5 fuentes · 3 orígenes independientes",
      image: "assets/sanidad-centro.jpg",
      imageAlt: "Vestíbulo luminoso y tranquilo de un centro de salud público español",
      caption: "Centro de atención primaria de la red pública.",
      credit: "RTVE",
      creditUrl: "https://www.rtve.es",
      publishedAt: "13:40",
      updatedAt: "15:10",
      sourcesCount: 5,
      independentOrigins: 3,
      body: [
        "El Ministerio de Sanidad y las consejerías autonómicas aprobaron este jueves por unanimidad el calendario común de vacunación a lo largo de toda la vida para 2027 durante el pleno del Consejo Interterritorial del Sistema Nacional de Salud.",
        "El acuerdo unifica las edades de administración de dos dosis pediátricas que presentaban diferencias entre comunidades y amplía la recomendación de inmunización frente al virus respiratorio sincitial a los mayores de 70 años con patologías crónicas.",
        "Las comunidades dispondrán del primer trimestre de 2027 para adaptar sus compras centralizadas y protocolos de citación en atención primaria.",
      ],
      claims: {
        confirmado: [
          {
            text: "El Consejo Interterritorial aprobó por unanimidad el calendario común de vacunación para 2027.",
            proofLabel: "Ministerio de Sanidad (nivel A)",
            proofUrl: "https://www.sanidad.gob.es",
            quote:
              "El pleno del Consejo Interterritorial ha aprobado por unanimidad el calendario común de vacunación para 2027.",
          },
        ],
        segun: [],
        enDisputa: [],
        abierto: [],
      },
      timeline: [
        {
          time: "15:10",
          text: "Sanidad publica el documento técnico del calendario acordado.",
          proof: "Ministerio de Sanidad",
        },
        {
          time: "13:40",
          text: "Las comunidades y el Ministerio aprueban por unanimidad la propuesta.",
          proof: "RTVE · elDiario.es",
        },
      ],
      sources: {
        oficiales: [
          {
            name: "Ministerio de Sanidad",
            detail: "Acuerdo del Consejo Interterritorial",
            url: "https://www.sanidad.gob.es",
          },
        ],
        propia: [
          { name: "RTVE", detail: "Cobertura del pleno y fotografía", url: "https://www.rtve.es" },
          { name: "elDiario.es", detail: "Detalle de pautas autonómicas", url: "https://www.eldiario.es" },
        ],
        teletipo: [
          { name: "ABC", detail: "Teletipo de Europa Press", url: "https://www.abc.es" },
          { name: "20minutos", detail: "Teletipo de EFE", url: "https://www.20minutos.es" },
        ],
      },
      related: [],
    },
    {
      id: "banco-espana-pib",
      section: "Economía",
      isLead: false,
      headline: "El Banco de España eleva tres décimas su previsión de crecimiento para este ejercicio",
      summary:
        "El informe trimestral sitúa el avance del PIB en el 2,7% gracias al consumo privado y la inversión en bienes de equipo, pero advierte de una desaceleración en las exportaciones industriales.",
      meta: "6 fuentes · 4 orígenes independientes",
      image: null,
      publishedAt: "10:30",
      updatedAt: "12:00",
      sourcesCount: 6,
      independentOrigins: 4,
      body: [
        "El Banco de España revisó al alza este jueves su previsión de crecimiento del Producto Interior Bruto (PIB) para el conjunto del año, que pasa del 2,4% al 2,7%, según el informe trimestral de proyecciones macroeconómicas.",
        "La institución atribuye la mejora a la evolución del consumo de los hogares, apoyado por el empleo, y a un repunte mayor de lo esperado en la inversión empresarial durante el tercer trimestre.",
        "Para el próximo ejercicio, el supervisor mantiene una senda más moderada del 2,1% y señala como principal riesgo externo la debilidad industrial de la zona euro.",
      ],
      claims: {
        confirmado: [
          {
            text: "El Banco de España elevó su previsión de crecimiento del PIB anual del 2,4% al 2,7%.",
            proofLabel: "Banco de España (nivel A)",
            proofUrl: "https://www.bde.es",
            quote:
              "Las proyecciones actualizadas revisan al alza el crecimiento del PIB en tres décimas, hasta el 2,7%.",
          },
        ],
        segun: [],
        enDisputa: [],
        abierto: [],
      },
      timeline: [
        {
          time: "10:30",
          text: "Publicación del informe trimestral de proyecciones macroeconómicas.",
          proof: "Banco de España",
        },
      ],
      sources: {
        oficiales: [
          { name: "Banco de España", detail: "Informe de proyecciones macroeconómicas", url: "https://www.bde.es" },
        ],
        propia: [
          { name: "El País", detail: "Análisis de componentes del PIB", url: "https://elpais.com" },
          {
            name: "El Confidencial",
            detail: "Comparativa con previsiones del Gobierno",
            url: "https://www.elconfidencial.com",
          },
        ],
        teletipo: [
          { name: "El Mundo", detail: "Teletipo de EFE", url: "https://www.elmundo.es" },
          { name: "La Vanguardia", detail: "Teletipo de EFE", url: "https://www.lavanguardia.com" },
          { name: "COPE", detail: "Teletipo de Europa Press", url: "https://www.cope.es" },
        ],
      },
      related: [
        {
          id: "ipc-noviembre",
          headline: "El IPC se modera al 2,4% en noviembre por el abaratamiento de la electricidad",
        },
      ],
    },
  ],
};

/**
 * Shorter stories so every list of the demo looks like a real edition: the rest of the front page,
 * the sections («Diario»: lead, two more, the side column and «Más de … hoy») and «El resto del día».
 * Complete enough to open (one confirmed claim, timeline and source), so they never hit the API.
 */
interface DemoStorySeed {
  id: string;
  section: SectionLabel;
  headline: string;
  summary: string;
  /** Hour of the last update, Madrid time */
  at: string;
  sources: number;
  origins: number;
  claim: { text: string; proof: string; url: string; official?: boolean };
  open?: { state: "en-disputa" | "abierto"; text: string };
  isLive?: boolean;
}

function demoStory(seed: DemoStorySeed): EditionStoryView {
  const openLabel = seed.open?.state === "en-disputa" ? "1 cuestión en disputa" : "1 cuestión abierta";
  const source = { name: seed.claim.proof, detail: "Documento citado en la ficha", url: seed.claim.url };
  const openClaim = seed.open ? [{ text: seed.open.text, proofLabel: "Ninguna fuente lo ha documentado aún", proofUrl: "" }] : [];
  return {
    id: seed.id,
    section: seed.section,
    isLive: seed.isLive,
    headline: seed.headline,
    summary: seed.summary,
    meta: [`${seed.sources} fuentes`, seed.open ? openLabel : ""].filter(Boolean).join(" · "),
    image: null,
    publishedAt: seed.at,
    publishedAtIso: demoIso(seed.at),
    updatedAt: seed.at,
    updatedAtIso: demoIso(seed.at),
    sourcesCount: seed.sources,
    independentOrigins: seed.origins,
    body: [seed.summary],
    claims: {
      confirmado: [{ text: seed.claim.text, proofLabel: seed.claim.proof, proofUrl: seed.claim.url }],
      segun: [],
      enDisputa: seed.open?.state === "en-disputa" ? openClaim : [],
      abierto: seed.open?.state === "abierto" ? openClaim : [],
    },
    timeline: [{ time: seed.at, text: seed.claim.text, proof: seed.claim.proof, proofUrl: seed.claim.url }],
    sources: {
      oficiales: seed.claim.official ? [source] : [],
      propia: seed.claim.official ? [] : [source],
      teletipo: [],
    },
    related: [],
  };
}

const EXTRA_SEEDS: DemoStorySeed[] = [
  // Nacional
  {
    id: "nac-oposiciones-boe",
    section: "Nacional",
    headline: "El BOE publica la convocatoria de 4.200 plazas de empleo público para la Administración del Estado",
    summary: "La oferta incluye 1.100 plazas de acceso libre para el cuerpo general administrativo y abre el plazo de solicitudes durante 20 días hábiles.",
    at: "08:10",
    sources: 3,
    origins: 2,
    claim: { text: "La convocatoria suma 4.200 plazas y el plazo de solicitud es de 20 días hábiles.", proof: "BOE", url: "https://www.boe.es/", official: true },
  },
  {
    id: "nac-supremo-hipotecas",
    section: "Nacional",
    headline: "El Tribunal Supremo fija doctrina sobre los plazos de devolución de gastos hipotecarios",
    summary: "La sentencia establece desde cuándo empieza a contar el plazo para reclamar los gastos de formalización de una hipoteca.",
    at: "13:25",
    sources: 6,
    origins: 3,
    claim: { text: "El plazo empieza a contar desde que el consumidor pudo conocer que la cláusula era abusiva.", proof: "Poder Judicial", url: "https://www.poderjudicial.es/", official: true },
    open: { state: "abierto", text: "Cuántas reclamaciones pendientes quedan afectadas por la sentencia." },
  },
  {
    id: "nac-incendios-fondos",
    section: "Nacional",
    headline: "El Consejo de Ministros aprueba el reparto de fondos de prevención de incendios forestales",
    summary: "Las comunidades autónomas recibirán 120 millones para desbroce, cortafuegos y vigilancia antes de la campaña de verano.",
    at: "14:50",
    sources: 5,
    origins: 3,
    claim: { text: "El reparto aprobado asciende a 120 millones de euros.", proof: "La Moncloa", url: "https://www.lamoncloa.gob.es/", official: true },
    open: { state: "en-disputa", text: "Si el criterio de reparto favorece a las comunidades con menos superficie forestal." },
  },
  {
    id: "nac-dgt-escolar",
    section: "Nacional",
    headline: "La DGT inicia el lunes una campaña de vigilancia de transporte escolar en carreteras secundarias",
    summary: "Durante una semana se revisarán la documentación de los autobuses, los tiempos de conducción y el uso de cinturones.",
    at: "11:40",
    sources: 2,
    origins: 1,
    claim: { text: "La campaña dura una semana y se centra en carreteras secundarias.", proof: "DGT", url: "https://www.dgt.es/", official: true },
  },
  // Internacional
  {
    id: "int-onu-sudan",
    section: "Internacional",
    headline: "La ONU solicita acceso humanitario continuado para cuatro corredores en Sudán del Sur",
    summary: "La Oficina de Coordinación de Asuntos Humanitarios pide garantías para el paso de convoyes durante la estación seca.",
    at: "12:30",
    sources: 5,
    origins: 3,
    claim: { text: "La petición afecta a cuatro corredores de suministro.", proof: "OCHA", url: "https://www.unocha.org/", official: true },
    open: { state: "abierto", text: "Si las partes aceptarán un alto el fuego en los corredores." },
  },
  {
    id: "int-alemania-presupuesto",
    section: "Internacional",
    headline: "El Parlamento alemán aprueba el presupuesto federal suplementario para infraestructuras energéticas",
    summary: "El crédito adicional financia redes eléctricas y almacenamiento, y se aprobó con el apoyo de la coalición de gobierno.",
    at: "15:05",
    sources: 4,
    origins: 3,
    claim: { text: "El Bundestag aprobó el presupuesto suplementario.", proof: "Deutsche Welle", url: "https://www.dw.com/es/" },
  },
  {
    id: "int-francia-interconexion",
    section: "Internacional",
    headline: "Francia amplía el calendario de interconexión eléctrica transfronteriza con el norte de España",
    summary: "El operador francés retrasa a 2029 la puesta en servicio de la línea por el golfo de Bizkaia.",
    at: "10:20",
    sources: 5,
    origins: 3,
    claim: { text: "La puesta en servicio pasa a 2029.", proof: "Red Eléctrica", url: "https://www.ree.es/", official: true },
    open: { state: "en-disputa", text: "Si el retraso se debe a la tramitación ambiental o a los costes." },
  },
  {
    id: "int-otan-defensa",
    section: "Internacional",
    headline: "Los ministros de Defensa de la OTAN se reúnen en Bruselas para revisar el gasto en munición",
    summary: "La reunión prepara los compromisos de producción conjunta que se aprobarán en la próxima cumbre.",
    at: "17:10",
    sources: 3,
    origins: 2,
    claim: { text: "La reunión se celebra en Bruselas y trata el gasto en munición.", proof: "OTAN", url: "https://www.nato.int/", official: true },
  },
  // Economía
  {
    id: "eco-tesoro-bonos",
    section: "Economía",
    headline: "El Tesoro coloca 5.100 millones en bonos a diez años con una ligera caída en la rentabilidad",
    summary: "La demanda duplicó la oferta y el interés medio bajó dos centésimas respecto a la subasta anterior.",
    at: "11:05",
    sources: 4,
    origins: 2,
    claim: { text: "El Tesoro adjudicó 5.100 millones en bonos a diez años.", proof: "Tesoro Público", url: "https://www.tesoro.es/", official: true },
  },
  {
    id: "eco-produccion-industrial",
    section: "Economía",
    headline: "La producción industrial en España repunta un 1,3% interanual impulsada por bienes intermedios",
    summary: "El índice corrige por calendario y deja atrás dos meses de descensos.",
    at: "09:00",
    sources: 3,
    origins: 2,
    claim: { text: "La producción industrial creció un 1,3% interanual.", proof: "INE", url: "https://www.ine.es/", official: true },
  },
  {
    id: "eco-exportaciones-agro",
    section: "Economía",
    headline: "Las exportaciones agroalimentarias españolas alcanzan un máximo acumulado hasta septiembre",
    summary: "Frutas, hortalizas y aceite de oliva explican la mayor parte del crecimiento.",
    at: "10:45",
    sources: 4,
    origins: 2,
    claim: { text: "Las exportaciones agroalimentarias marcan un máximo acumulado hasta septiembre.", proof: "Ministerio de Agricultura", url: "https://www.mapa.gob.es/", official: true },
  },
  // Tecnología
  {
    id: "tec-incibe-sms",
    section: "Tecnología",
    headline: "INCIBE alerta de una campaña de SMS que suplanta a entidades bancarias",
    summary: "Los mensajes avisan de un supuesto cargo y enlazan a una web que imita la del banco para robar las claves.",
    at: "16:20",
    sources: 4,
    origins: 2,
    claim: { text: "INCIBE ha detectado una campaña de SMS que suplanta a bancos.", proof: "INCIBE", url: "https://www.incibe.es/", official: true },
  },
  {
    id: "tec-aesia-registro",
    section: "Tecnología",
    headline: "La agencia española de supervisión de la IA abre el registro de sistemas de alto riesgo",
    summary: "Las empresas que usen inteligencia artificial en contratación, crédito o educación deberán inscribir sus sistemas.",
    at: "12:00",
    sources: 5,
    origins: 3,
    claim: { text: "El registro afecta a sistemas de alto riesgo según el reglamento europeo.", proof: "AESIA", url: "https://aesia.digital.gob.es/", official: true },
    open: { state: "abierto", text: "Qué sanciones habrá por no inscribir un sistema a tiempo." },
  },
  {
    id: "tec-5g-industrial",
    section: "Tecnología",
    headline: "Transformación Digital adjudica la banda de 26 GHz para redes 5G en entornos industriales",
    summary: "Las licencias permiten a fábricas y puertos montar redes privadas de alta capacidad.",
    at: "13:10",
    sources: 3,
    origins: 2,
    claim: { text: "La banda de 26 GHz se adjudica para redes 5G industriales.", proof: "Ministerio para la Transformación Digital", url: "https://digital.gob.es/", official: true },
  },
  {
    id: "tec-fibra-cnmc",
    section: "Tecnología",
    headline: "La CNMC informa de que la fibra hasta el hogar supera los 17 millones de accesos",
    summary: "El cobre ya representa menos del 3% de las líneas de banda ancha fija.",
    at: "10:00",
    sources: 3,
    origins: 2,
    claim: { text: "Los accesos de fibra hasta el hogar superan los 17 millones.", proof: "CNMC", url: "https://www.cnmc.es/", official: true },
  },
  {
    id: "tec-nis2-guia",
    section: "Tecnología",
    headline: "El CCN publica una guía para notificar incidentes de ciberseguridad bajo la directiva NIS2",
    summary: "La guía fija plazos y formularios para las entidades obligadas.",
    at: "17:35",
    sources: 2,
    origins: 1,
    claim: { text: "La guía fija plazos de notificación de incidentes.", proof: "CCN-CERT", url: "https://www.ccn-cert.cni.es/", official: true },
  },
  // Ciencia
  {
    id: "cien-gripe",
    section: "Ciencia",
    headline: "Sanidad da por iniciada la temporada de gripe con 62 casos por 100.000 habitantes",
    summary: "La incidencia supera el umbral epidémico dos semanas antes que el año pasado.",
    at: "14:15",
    sources: 5,
    origins: 3,
    claim: { text: "La incidencia es de 62 casos por 100.000 habitantes.", proof: "Instituto de Salud Carlos III", url: "https://www.isciii.es/", official: true },
    open: { state: "abierto", text: "Si el pico llegará antes de Navidad." },
  },
  {
    id: "cien-omm-calor",
    section: "Ciencia",
    headline: "La OMM sitúa 2026 entre los tres años más cálidos desde que hay registros",
    summary: "El informe provisional atribuye la anomalía a la combinación del calentamiento global y el fenómeno de El Niño.",
    at: "11:30",
    sources: 6,
    origins: 4,
    claim: { text: "2026 está entre los tres años más cálidos registrados.", proof: "OMM", url: "https://wmo.int/es", official: true },
    open: { state: "en-disputa", text: "Si 2026 será el año más cálido en España: los cálculos de AEMET y del informe difieren." },
  },
  {
    id: "cien-csic-sequia",
    section: "Ciencia",
    headline: "El CSIC presenta un mapa de riesgo de sequía para las cuencas del sureste",
    summary: "El modelo combina precipitación, temperatura y extracciones de agua para anticipar el riesgo a seis meses.",
    at: "09:40",
    sources: 3,
    origins: 2,
    claim: { text: "El mapa anticipa el riesgo de sequía a seis meses.", proof: "CSIC", url: "https://www.csic.es/", official: true },
  },
  {
    id: "cien-esa-hielo",
    section: "Ciencia",
    headline: "La ESA confirma para la primavera de 2027 el lanzamiento de su satélite de observación del hielo",
    summary: "La misión medirá el grosor del hielo marino y de los glaciares con un radar de doble frecuencia.",
    at: "15:50",
    sources: 3,
    origins: 2,
    claim: { text: "El lanzamiento se prevé en la primavera de 2027.", proof: "ESA", url: "https://www.esa.int/", official: true },
  },
  {
    id: "cien-aemet-fin-lluvias",
    section: "Ciencia",
    headline: "AEMET prevé el fin del episodio de lluvias intensas en el litoral mediterráneo para el sábado",
    summary: "Las precipitaciones remitirán de norte a sur a partir de la madrugada.",
    at: "18:05",
    sources: 2,
    origins: 1,
    claim: { text: "El episodio de lluvias terminará el sábado.", proof: "AEMET", url: "https://www.aemet.es/", official: true },
  },
  // Cultura
  {
    id: "cul-prado-horario",
    section: "Cultura",
    headline: "El Museo del Prado amplía en enero su horario gratuito de los domingos por la tarde",
    summary: "La entrada gratuita empezará una hora antes y se mantendrá el acceso con reserva previa.",
    at: "12:45",
    sources: 3,
    origins: 2,
    claim: { text: "El horario gratuito empieza una hora antes a partir de enero.", proof: "Museo del Prado", url: "https://www.museodelprado.es/", official: true },
  },
  {
    id: "cul-bne-partituras",
    section: "Cultura",
    headline: "La Biblioteca Nacional digitaliza 40.000 partituras históricas y las abre en su web",
    summary: "La colección incluye zarzuela, música religiosa y cuadernos de canciones populares de los siglos XVIII y XIX.",
    at: "10:30",
    sources: 2,
    origins: 2,
    claim: { text: "Se han digitalizado 40.000 partituras.", proof: "Biblioteca Nacional de España", url: "https://www.bne.es/", official: true },
  },
  {
    id: "cul-bic-molinos",
    section: "Cultura",
    headline: "Cultura inicia la declaración como Bien de Interés Cultural de los molinos de viento de La Mancha",
    summary: "El expediente protege 34 molinos y su entorno paisajístico.",
    at: "16:00",
    sources: 3,
    origins: 2,
    claim: { text: "El expediente incluye 34 molinos.", proof: "Ministerio de Cultura", url: "https://www.cultura.gob.es/", official: true },
    open: { state: "abierto", text: "Qué limitaciones tendrán las instalaciones eólicas cercanas." },
  },
  {
    id: "cul-ine-gasto",
    section: "Cultura",
    headline: "El gasto de los hogares en cultura creció un 4% en 2025, según el anuario de estadísticas culturales",
    summary: "Los libros y los espectáculos en directo explican la mayor parte del aumento.",
    at: "09:20",
    sources: 2,
    origins: 1,
    claim: { text: "El gasto de los hogares en cultura creció un 4% en 2025.", proof: "Ministerio de Cultura", url: "https://www.cultura.gob.es/", official: true },
  },
];
const EXTRA_STORIES = EXTRA_SEEDS.map(demoStory);

/** The rest of «Lo importante», after the five featured stories, by importance. */
const DEMO_COMPACT_IDS = [
  "nac-oposiciones-boe",
  "int-onu-sudan",
  "eco-tesoro-bonos",
  "tec-incibe-sms",
  "nac-supremo-hipotecas",
  "cien-gripe",
];

/** Each section's list by importance; the remaining stories of the section go to «Más de … hoy». */
const DEMO_SECTIONS: Partial<Record<SectionLabel, string[]>> = {
  Nacional: ["reforma-cercanias", "calendario-vacunas", "nac-oposiciones-boe", "nac-supremo-hipotecas", "nac-incendios-fondos"],
  Internacional: ["ue-plataformas", "int-onu-sudan", "int-alemania-presupuesto", "int-francia-interconexion"],
  Economía: ["ipc-noviembre", "banco-espana-pib", "eco-tesoro-bonos", "eco-produccion-industrial"],
  Tecnología: ["tec-incibe-sms", "tec-aesia-registro", "tec-5g-industrial", "tec-fibra-cnmc"],
  Ciencia: ["cien-gripe", "cien-omm-calor", "cien-csic-sequia", "cien-esa-hielo"],
  // Three stories only: the «Diario» layout without its left column
  Cultura: ["cul-prado-horario", "cul-bne-partituras", "cul-bic-molinos"],
};

const featuredStories: EditionStoryView[] = BASE_EDITION.featured.map((story) => ({
  ...story,
  publishedAtIso: story.publishedAtIso ?? demoIso(story.publishedAt),
  updatedAtIso: story.updatedAtIso ?? demoIso(story.updatedAt),
}));
const storiesById = Object.fromEntries([...featuredStories, ...EXTRA_STORIES].map((story) => [story.id, story]));
const onFront = new Set([...featuredStories.map((s) => s.id), ...DEMO_COMPACT_IDS]);

/**
 * Fallback seed snapshot served by /api/edition before the first live ingestion run
 * populates KV/D1, so local dev and visual verification work immediately out of the box.
 * Same shape as a real edition (src/edition/snapshot.ts): every list resolves through storiesById.
 */
export const DEMO_EDITION_SNAPSHOT: EditionSnapshot = {
  ...BASE_EDITION,
  featured: featuredStories,
  compact: DEMO_COMPACT_IDS.map((id) => {
    const story = storiesById[id]!;
    return { id, section: story.section, headline: story.headline, meta: story.meta };
  }),
  sections: DEMO_SECTIONS,
  // «El resto del día»: everything not on the front page, newest first
  day: EXTRA_STORIES.filter((story) => !onFront.has(story.id))
    .sort((a, b) => Date.parse(b.updatedAtIso!) - Date.parse(a.updatedAtIso!))
    .map(
      (story): EditionDayItem => ({
        id: story.id,
        section: story.section,
        headline: story.headline,
        summary: story.summary,
        meta: story.meta,
        updatedAt: story.updatedAt,
        updatedAtIso: story.updatedAtIso!,
      })
    ),
  storiesById,
};
