import type { SampleFamily } from './sample-questionnaire';

/**
 * Preguntas puntuables del cuestionario de PRUEBA (PF-98), solo desarrollo y
 * QA. Generadas de los bancos experimentales de la transferencia técnica (los
 * archivos `metodologia_experimental` de cada familia en
 * `score-next/experimental`): el código es el id del banco en minúsculas
 * (`EST-F01-01` → `est_f01_01`), así las reglas de coherencia y KO de la
 * referencia (PF-97) se pueden aplicar. B2B une los bancos de empresa y
 * profesional. Las opciones son cinco niveles genéricos con puntos 1–5 y
 * evidencia E3 (declarado con certeza): son datos de ejemplo, no la rúbrica
 * aprobada.
 */

export interface SampleScoredQuestion {
  code: string;
  text: string;
  dimension:
    | 'STRATEGY'
    | 'PRODUCT'
    | 'OPERATIONS'
    | 'FINANCE'
    | 'LEGAL'
    | 'MARKET'
    | 'AUDIENCE'
    | 'RELATIONSHIPS'
    | 'DATA'
    | 'REVENUE';
  axes: ('MATURITY' | 'POTENTIAL')[];
}

export const SAMPLE_SCORED_QUESTIONS: Record<
  SampleFamily,
  SampleScoredQuestion[]
> = {
  PROJECT: [
    {
      code: 'est_f01_01',
      text: 'Foco estrategico y planificacion operativa',
      dimension: 'STRATEGY',
      axes: ['MATURITY'],
    },
    {
      code: 'est_f01_02',
      text: 'Diferenciacion y espacio competitivo futuro',
      dimension: 'STRATEGY',
      axes: ['POTENTIAL'],
    },
    {
      code: 'pro_f01_01',
      text: 'Calidad probada y consistencia de repertorio/show actual',
      dimension: 'PRODUCT',
      axes: ['MATURITY'],
    },
    {
      code: 'pro_f01_02',
      text: 'Capacidad creativa sostenida y extension de oferta',
      dimension: 'PRODUCT',
      axes: ['POTENTIAL'],
    },
    {
      code: 'aud_f01_01',
      text: 'Comunidad propia y retencion vs. expansion organica de demanda',
      dimension: 'AUDIENCE',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'aud_f01_02',
      text: 'Conversion real de la audiencia en compromiso economico',
      dimension: 'AUDIENCE',
      axes: ['MATURITY'],
    },
    {
      code: 'mer_f01_01',
      text: 'Canales activos de distribucion y presencia comercial',
      dimension: 'MARKET',
      axes: ['MATURITY'],
    },
    {
      code: 'mer_f01_02',
      text: 'Demanda capturable y expansion de mercados futuros',
      dimension: 'MARKET',
      axes: ['POTENTIAL'],
    },
    {
      code: 'rel_f01_01',
      text: 'Solidez de acuerdos y red operativa vigente',
      dimension: 'RELATIONSHIPS',
      axes: ['MATURITY'],
    },
    {
      code: 'rel_f01_02',
      text: 'Acceso estrategico a aliados y oportunidades',
      dimension: 'RELATIONSHIPS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ope_f01_01',
      text: 'Procesos, roles, herramientas y disciplina de ejecucion',
      dimension: 'OPERATIONS',
      axes: ['MATURITY'],
    },
    {
      code: 'ope_f01_02',
      text: 'Capacidad de ejecucion hoy vs. escalabilidad operativa sin cuello de botella',
      dimension: 'OPERATIONS',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'dat_f01_01',
      text: 'Gobierno de catalogo, identificadores y trazabilidad operativa',
      dimension: 'DATA',
      axes: ['MATURITY'],
    },
    {
      code: 'dat_f01_02',
      text: 'Lectura de senales y aprendizaje accionable para futuras decisiones',
      dimension: 'DATA',
      axes: ['POTENTIAL'],
    },
    {
      code: 'leg_f01_01',
      text: 'Claridad de titularidad y division de derechos sobre repertorio y marca',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f01_02',
      text: 'Contratos clave y autorizaciones criticas documentadas',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f01_03',
      text: 'Registros efectivos en sociedades de gestion e identidades legales',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f01_04',
      text: 'Libertad de explotacion comercial y ausencia de bloqueos futuros',
      dimension: 'LEGAL',
      axes: ['POTENTIAL'],
    },
    {
      code: 'fin_f01_01',
      text: 'Separacion financiera, registro contable y visibilidad de caja',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f01_02',
      text: 'Solvencia operativa, reservas y carga de deuda exigible',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f01_03',
      text: 'Capacitacion economica para invertir y absorber oportunidades futuras',
      dimension: 'FINANCE',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ing_f01_01',
      text: 'Flujos reales de ingreso y diversificacion actual',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f01_02',
      text: 'Concentracion critica de ingresos',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f01_03',
      text: 'Explotacion activa del repertorio (hecho) y opcionalidad economica futura (hipotesis)',
      dimension: 'REVENUE',
      axes: ['POTENTIAL'],
    },
  ],
  B2B: [
    {
      code: 'est_f02_01',
      text: 'Foco estrategico y gobierno comercial B2B',
      dimension: 'STRATEGY',
      axes: ['MATURITY'],
    },
    {
      code: 'est_f02_02',
      text: 'Diferenciacion competitiva defendible',
      dimension: 'STRATEGY',
      axes: ['POTENTIAL'],
    },
    {
      code: 'prd_f02_emp_01',
      text: 'Calidad probada de servicios y activos comerciales B2B',
      dimension: 'PRODUCT',
      axes: ['MATURITY'],
    },
    {
      code: 'prd_f02_emp_02',
      text: 'Evolucion de portafolio y activos comerciales repetibles',
      dimension: 'PRODUCT',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ope_f02_emp_01',
      text: 'Procesos, roles, SLA y disciplina operativa empresarial',
      dimension: 'OPERATIONS',
      axes: ['MATURITY'],
    },
    {
      code: 'ope_f02_emp_02',
      text: 'Capacidad instalada actual vs. escalabilidad operativa',
      dimension: 'OPERATIONS',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'fin_f02_01',
      text: 'Separacion financiera, registro contable y control de caja',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f02_02',
      text: 'Solvencia operativa, liquidez y carga de obligaciones',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f02_03',
      text: 'Capacidad financiera para invertir y absorber crecimiento',
      dimension: 'FINANCE',
      axes: ['POTENTIAL'],
    },
    {
      code: 'leg_f02_emp_01',
      text: 'Formalizacion societaria y contratacion comercial B2B',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f02_emp_02',
      text: 'Titularidad de activos empresariales y cumplimiento normativo',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f02_04',
      text: 'Libertad contractual y ausencia de bloqueos futuros',
      dimension: 'LEGAL',
      axes: ['POTENTIAL'],
    },
    {
      code: 'mer_f02_01',
      text: 'Cartera activa, canales de captacion y recurrencia',
      dimension: 'MARKET',
      axes: ['MATURITY'],
    },
    {
      code: 'mer_f02_02',
      text: 'Oportunidades y mercados B2B capturables',
      dimension: 'MARKET',
      axes: ['POTENTIAL'],
    },
    {
      code: 'aud_f02_01',
      text: 'Comunidad propia en empresa hibrida (peso experimental 0 %)',
      dimension: 'AUDIENCE',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'rel_f02_emp_01',
      text: 'Solidez de red comercial, proveedores e instituciones',
      dimension: 'RELATIONSHIPS',
      axes: ['MATURITY'],
    },
    {
      code: 'rel_f02_emp_02',
      text: 'Apalancamiento relacional para expansion B2B',
      dimension: 'RELATIONSHIPS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'dat_f02_01',
      text: 'Trazabilidad de clientes, entregables, creditos e identificadores',
      dimension: 'DATA',
      axes: ['MATURITY'],
    },
    {
      code: 'dat_f02_02',
      text: 'Uso de indicadores comerciales y aprendizaje accionable',
      dimension: 'DATA',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ing_f02_01',
      text: 'Previsibilidad y diversificacion de flujos de ingreso',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f02_02',
      text: 'Concentracion critica en un unico cliente o contratante',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f02_03',
      text: 'Escalabilidad economica y nuevas vias B2B',
      dimension: 'REVENUE',
      axes: ['POTENTIAL'],
    },
    {
      code: 'prd_f02_pro_01',
      text: 'Calidad, consistencia y trayectoria verificable del oficio',
      dimension: 'PRODUCT',
      axes: ['MATURITY'],
    },
    {
      code: 'prd_f02_pro_02',
      text: 'Evolucion profesional y expansion del valor ofrecido',
      dimension: 'PRODUCT',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ope_f02_pro_01',
      text: 'Disciplina de entrega y metodo independiente (no penaliza trabajar solo)',
      dimension: 'OPERATIONS',
      axes: ['MATURITY'],
    },
    {
      code: 'ope_f02_pro_02',
      text: 'Crecimiento compatible con la practica independiente',
      dimension: 'OPERATIONS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'leg_f02_pro_01',
      text: 'Acuerdos escritos de honorarios y derechos/regalias cuando apliquen',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'rel_f02_pro_01',
      text: 'Reputacion verificable sustentada en trabajos reales',
      dimension: 'RELATIONSHIPS',
      axes: ['MATURITY'],
    },
    {
      code: 'rel_f02_pro_02',
      text: 'Acceso organico a aliados y contratantes de mayor calibre',
      dimension: 'RELATIONSHIPS',
      axes: ['POTENTIAL'],
    },
  ],
  CATALOG: [
    {
      code: 'prd_f03_01',
      text: 'Terminacion tecnica y estandar profesional del activo',
      dimension: 'PRODUCT',
      axes: ['MATURITY'],
    },
    {
      code: 'prd_f03_02',
      text: 'Vigencia artistica y adaptabilidad multi-formato',
      dimension: 'PRODUCT',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ope_f03_01',
      text: 'Custodia de materiales y capacidad operativa de licenciamiento',
      dimension: 'OPERATIONS',
      axes: ['MATURITY'],
    },
    {
      code: 'ope_f03_02',
      text: 'Preparacion operativa para expansion de ventanas del activo',
      dimension: 'OPERATIONS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'dat_f03_01',
      text: 'Codigos estandar (ISRC, ISWC, IPI) e inscripciones tecnicas',
      dimension: 'DATA',
      axes: ['MATURITY'],
    },
    {
      code: 'dat_f03_02',
      text: 'Inteligencia de datos historicos del activo para decisiones futuras',
      dimension: 'DATA',
      axes: ['POTENTIAL'],
    },
    {
      code: 'leg_f03_01',
      text: 'Claridad de titularidad diferenciando composicion y fonograma',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f03_02',
      text: 'Splits escritos, cesiones y autorizaciones criticas',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f03_03',
      text: 'Cargas, gravamenes, licencias exclusivas o vencimientos vigentes',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f03_04',
      text: 'Libertad juridica de explotacion futura y aptitud para estructuracion',
      dimension: 'LEGAL',
      axes: ['POTENTIAL'],
    },
    {
      code: 'mer_f03_01',
      text: 'Circulacion y presencia comercial actual del activo',
      dimension: 'MARKET',
      axes: ['MATURITY'],
    },
    {
      code: 'mer_f03_02',
      text: 'Demanda capturable y potencial de economias generadas sin sumar Capa 2/3',
      dimension: 'MARKET',
      axes: ['POTENTIAL'],
    },
    {
      code: 'aud_f03_01',
      text: 'Retencion real del oyente vs. expansion organica de la cancion',
      dimension: 'AUDIENCE',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'fin_f03_01',
      text: 'Trazabilidad financiera neta y control de costos/adelantos del activo',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f03_02',
      text: 'Limpieza financiera futura y ausencia de trabas de recoupment',
      dimension: 'FINANCE',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ing_f03_01',
      text: 'Flujos reales actuales atribuibles al activo sin doble conteo',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f03_02',
      text: 'Concentracion critica de ingresos del activo (no_aplica si aun es $0)',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f03_03',
      text: 'Potencial economico futuro del activo (independiente de si cobra regalias hoy)',
      dimension: 'REVENUE',
      axes: ['POTENTIAL'],
    },
  ],
  EVENT: [
    {
      code: 'est_f04_01',
      text: 'Concepto, propuesta y objetivos de la edicion o gira',
      dimension: 'STRATEGY',
      axes: ['MATURITY'],
    },
    {
      code: 'est_f04_02',
      text: 'Repetibilidad y escalabilidad territorial del formato',
      dimension: 'STRATEGY',
      axes: ['POTENTIAL'],
    },
    {
      code: 'prd_f04_01',
      text: 'Curaduria, experiencia tecnica e historial de ediciones',
      dimension: 'PRODUCT',
      axes: ['MATURITY'],
    },
    {
      code: 'prd_f04_02',
      text: 'Diferenciacion futura de cartel y experiencia',
      dimension: 'PRODUCT',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ope_f04_01',
      text: 'Produccion, venue, logistica, seguridad y contingencias',
      dimension: 'OPERATIONS',
      axes: ['MATURITY'],
    },
    {
      code: 'ope_f04_02',
      text: 'Capacidad operativa para girar o ampliar escala',
      dimension: 'OPERATIONS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'leg_f04_01',
      text: 'Contratos con artistas, venues y proveedores clave',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f04_02',
      text: 'Permisos, seguros y licencias por fecha y jurisdiccion',
      dimension: 'LEGAL',
      axes: ['MATURITY'],
    },
    {
      code: 'leg_f04_03',
      text: 'Portabilidad juridica para proximas ediciones o giras',
      dimension: 'LEGAL',
      axes: ['POTENTIAL'],
    },
    {
      code: 'mer_f04_01',
      text: 'Demanda comprobada vs. aforo y estrategia de precios',
      dimension: 'MARKET',
      axes: ['MATURITY'],
    },
    {
      code: 'mer_f04_02',
      text: 'Nuevas ciudades, plazas y demanda capturable',
      dimension: 'MARKET',
      axes: ['POTENTIAL'],
    },
    {
      code: 'aud_f04_01',
      text: 'Entradas pagadas reales vs. asistencia y arrastre organico',
      dimension: 'AUDIENCE',
      axes: ['MATURITY', 'POTENTIAL'],
    },
    {
      code: 'rel_f04_01',
      text: 'Red operativa con venues, ticketeras, marcas y autoridades',
      dimension: 'RELATIONSHIPS',
      axes: ['MATURITY'],
    },
    {
      code: 'rel_f04_02',
      text: 'Acceso a patrocinadores, co-promotores y circuitos de gira',
      dimension: 'RELATIONSHIPS',
      axes: ['POTENTIAL'],
    },
    {
      code: 'dat_f04_01',
      text: 'Trazabilidad de ventas reales, ocupacion y cortesias',
      dimension: 'DATA',
      axes: ['MATURITY'],
    },
    {
      code: 'dat_f04_02',
      text: 'Informacion para proyectar viabilidad y velocidad de venta',
      dimension: 'DATA',
      axes: ['POTENTIAL'],
    },
    {
      code: 'fin_f04_01',
      text: 'Presupuesto completo, punto de equilibrio y capital de trabajo',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f04_02',
      text: 'Resultado financiero neto o liquidez de cobertura actual',
      dimension: 'FINANCE',
      axes: ['MATURITY'],
    },
    {
      code: 'fin_f04_03',
      text: 'Capacidad financiera para financiar proximas ediciones o fechas',
      dimension: 'FINANCE',
      axes: ['POTENTIAL'],
    },
    {
      code: 'ing_f04_01',
      text: 'Venta efectiva, patrocinios cobrados y diversificacion actual',
      dimension: 'REVENUE',
      axes: ['MATURITY'],
    },
    {
      code: 'ing_f04_02',
      text: 'Potencial de monetizacion futura sin atribuir impacto externo',
      dimension: 'REVENUE',
      axes: ['POTENTIAL'],
    },
  ],
};
