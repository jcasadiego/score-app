import type { FactCode, ScoringProfile } from '../../../generated/prisma/enums';
import type { RuleDefinition } from './methodology';

/**
 * Reglas de coherencia, riesgo, desempeño económico, mejora y KO del motor
 * interno (PF-97), portadas tal cual de los bancos experimentales de la
 * transferencia técnica (`reglas_*` de cada `<familia>_metodologia_experimental.json`).
 * EXPERIMENTALES: no están aprobadas por el cliente. Cada pregunta va por su
 * código del cuestionario (el id del banco en minúsculas: `FIN-F01-01` →
 * `fin_f01_01`); mapearlas a los códigos del cuestionario oficial es PF-26.
 * Ninguna aplica un tope: todas son alertas para el revisor.
 *
 * Las condiciones `fact` leen el hecho que recoge la pregunta (PF-107), por
 * el código de la pregunta y el nombre del campo en la metodología del
 * cliente (`FACT_FIELDS`). Solo un Sí o un No pueden cumplirlas.
 */
/** Campo de la metodología del cliente que corresponde a cada hecho (PF-107). */
export const FACT_FIELDS: Record<FactCode, string> = {
  ACTIVE_INCOME_REPERTOIRE: 'repertorio_ingresos_activos',
  ASSET_EARNS_CURRENT_ROYALTIES: 'activo_genera_regalias_actuales',
  CRITICAL_PERMITS_PENDING_NEAR_DATE:
    'permisos_criticos_pendientes_cerca_fecha',
  ROYALTY_OR_RIGHTS_MODEL: 'modelo_con_regalias_o_derechos',
  SOLO_BY_DESIGN: 'trabaja_en_solitario_por_diseno',
  SEPARATES_TOURISM_IMPACT_FROM_REVENUE: 'separa_impacto_turistico_de_ingresos',
  SEPARATES_LAYER_ONE_FROM_EXTERNAL_IMPACT: 'separa_capa1_de_impacto_externo',
  CLEAR_COMPOSITION_RECORDING_SPLIT: 'separacion_composicion_fonograma_clara',
  OWN_AUDIENCE_COMMUNITY: 'tiene_comunidad_audiencia_propia',
  HYBRID_COMPANY_WITH_AUDIENCE: 'empresa_hibrida_con_audiencia',
};

export const RULE_CATALOG: Record<ScoringProfile, RuleDefinition[]> = {
  PROJECT: [
    {
      code: 'COH-01',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara alta solvencia financiera sin registro contable ni visibilidad básica de caja.',
      questions: ['fin_f01_01', 'fin_f01_02'],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f01_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'points',
          question: 'fin_f01_02',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
      ],
    },
    {
      code: 'COH-02',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara claridad de titularidad legal sin contratos ni autorizaciones clave documentadas.',
      questions: ['leg_f01_01', 'leg_f01_02'],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f01_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'leg_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'COH-03',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara comunidad propia consolidada con conversión económica mínima o nula.',
      questions: ['aud_f01_01', 'aud_f01_02'],
      conditions: [
        {
          kind: 'points',
          question: 'aud_f01_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'aud_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-04',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara planificación estratégica estructurada sin disciplina ni procesos operativos mínimos.',
      questions: ['est_f01_01', 'ope_f01_01'],
      conditions: [
        {
          kind: 'points',
          question: 'est_f01_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ope_f01_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-05',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara alto gobierno de datos sin orden financiero elemental.',
      questions: ['dat_f01_01', 'fin_f01_01'],
      conditions: [
        {
          kind: 'points',
          question: 'dat_f01_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'fin_f01_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-06',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara ingresos diversificados pero más del 80 % depende de una única fuente.',
      questions: ['ing_f01_01', 'ing_f01_02'],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f01_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-FIN-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'FIN-F01-01 <= 1 y FIN-F01-02 <= 1 (sin control ni caja / riesgo de continuidad).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f01_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'fin_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-LEG-01',
      type: 'KO',
      mode: 'ANY',
      description:
        'LEG-F01-01 == 1 o LEG-F01-04 == 1 (bloqueo critico o disputa de titularidad/explotacion).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f01_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'leg_f01_04',
          axis: 'POTENTIAL',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-LEG-02',
      type: 'KO',
      mode: 'ALL',
      description:
        'LEG-F01-02 <= 2 Y campo factual independiente repertorio_ingresos_activos == true en ING-F01-03.',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'fact',
          question: 'ing_f01_03',
          field: 'repertorio_ingresos_activos',
          value: true,
        },
      ],
    },
    {
      code: 'KO-ING-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'ING-F01-02 == 1 (concentracion >80 % de ingresos en una unica fuente).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f01_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
  ],
  B2B_COMPANY: [
    {
      code: 'COH-F02-EMP-01',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara alta solvencia empresarial sin registro contable ni control de caja.',
      questions: ['fin_f02_01', 'fin_f02_02'],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f02_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'points',
          question: 'fin_f02_02',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
      ],
    },
    {
      code: 'COH-F02-EMP-02',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara estrategia B2B formalizada sin procesos ni SLA operativos minimos.',
      questions: ['est_f02_01', 'ope_f02_emp_01'],
      conditions: [
        {
          kind: 'points',
          question: 'est_f02_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ope_f02_emp_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-F02-EMP-03',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara ingresos diversificados pero depende en >80 % de un unico cliente.',
      questions: ['ing_f02_01', 'ing_f02_02'],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f02_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f02_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F02-EMP-FIN-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'FIN-F02-01 <= 1 y FIN-F02-02 <= 1 (sin control financiero ni liquidez de continuidad).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f02_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'fin_f02_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F02-EMP-LEG-01',
      type: 'KO',
      mode: 'ANY',
      description:
        'LEG-F02-EMP-01 <= 1 o LEG-F02-04 <= 1 (informalidad contractual severa o bloqueo comercial).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f02_emp_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'leg_f02_04',
          axis: 'POTENTIAL',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F02-EMP-ING-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'ING-F02-02 <= 1 (concentracion >80 % de facturacion en un unico cliente B2B).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f02_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
  ],
  B2B_PROFESSIONAL: [
    {
      code: 'COH-F02-PRO-01',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara alta solvencia financiera sin registro ni separacion elemental de cuentas.',
      questions: ['fin_f02_01', 'fin_f02_02'],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f02_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'points',
          question: 'fin_f02_02',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
      ],
    },
    {
      code: 'COH-F02-PRO-02',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara altisima reputacion profesional pero sin consistencia ni trabajos reales verificables.',
      questions: ['rel_f02_pro_01', 'prd_f02_pro_01'],
      conditions: [
        {
          kind: 'points',
          question: 'rel_f02_pro_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'prd_f02_pro_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-F02-PRO-03',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara diversificacion de ingresos pero depende >80 % de un unico contratante.',
      questions: ['ing_f02_01', 'ing_f02_02'],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f02_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f02_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F02-PRO-LEG-01',
      type: 'KO',
      mode: 'ANY',
      description:
        'LEG-F02-PRO-01 <= 1 o LEG-F02-04 <= 1 (ausencia critica de acuerdos o bloqueo de ejercicio; nunca por trabajar por honorarios).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f02_pro_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'leg_f02_04',
          axis: 'POTENTIAL',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F02-PRO-ING-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'ING-F02-02 <= 1 (concentracion >80 % de ingresos en un unico contratante o artista).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f02_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
  ],
  CATALOG: [
    {
      code: 'COH-F03-01',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara titularidad obra/fonograma clara pero carece por completo de splits o cesiones documentadas.',
      questions: ['leg_f03_01', 'leg_f03_02'],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f03_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'leg_f03_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'COH-F03-02',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara trazabilidad sofisticada de liquidaciones sobre un activo sin regalias actuales (requiere aclaracion).',
      questions: ['fin_f03_01', 'ing_f03_01', 'ing_f03_03'],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f03_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f03_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'fact',
          question: 'ing_f03_03',
          field: 'activo_genera_regalias_actuales',
          value: false,
        },
      ],
    },
    {
      code: 'COH-F03-03',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara codigos e inscripciones impecables mientras la titularidad juridica obra vs. master es confusa.',
      questions: ['dat_f03_01', 'leg_f03_01'],
      conditions: [
        {
          kind: 'points',
          question: 'dat_f03_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'leg_f03_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-F03-04',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara ingresos diversificados pero >80 % depende de una unica fuente o track.',
      questions: ['ing_f03_01', 'ing_f03_02'],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f03_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f03_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F03-LEG-01',
      type: 'KO',
      mode: 'ANY',
      description:
        'LEG-F03-01 <= 1 o LEG-F03-04 <= 1 (disputa o bloqueo de titularidad/explotacion del activo).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f03_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'leg_f03_04',
          axis: 'POTENTIAL',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F03-LEG-02',
      type: 'KO',
      mode: 'ALL',
      description:
        'LEG-F03-02 <= 2 Y campo factual independiente activo_genera_regalias_actuales == true en ING-F03-03.',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f03_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'fact',
          question: 'ing_f03_03',
          field: 'activo_genera_regalias_actuales',
          value: true,
        },
      ],
    },
    {
      code: 'KO-F03-ING-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'ING-F03-02 <= 1 (concentracion >80 % de ingresos del catalogo en un unico track o fuente).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'ing_f03_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
  ],
  EVENT: [
    {
      code: 'COH-F04-02',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara demanda alta comprobada pero ingresos efectivos cobrados muy bajos (revisar cortesias o patrocinios no cobrados).',
      questions: ['mer_f04_01', 'ing_f04_01'],
      conditions: [
        {
          kind: 'points',
          question: 'mer_f04_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ing_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'COH-F04-03',
      type: 'COHERENCE',
      mode: 'ALL',
      description:
        'Declara concepto estrategico consolidado sin base minima de produccion ni seguridad.',
      questions: ['est_f04_01', 'ope_f04_01'],
      conditions: [
        {
          kind: 'points',
          question: 'est_f04_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'ope_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'RSG-F04-01',
      type: 'RISK',
      mode: 'ALL',
      description:
        'Riesgo economico por presupuesto/breakeven fragil combinado con demanda sin validar.',
      questions: ['fin_f04_01', 'mer_f04_01'],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'points',
          question: 'mer_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'DES-F04-01',
      type: 'ECONOMIC_PERFORMANCE',
      mode: 'ALL',
      description:
        'Evento exitoso comercialmente en asistencia (AUD-F04-01 M >= 4) pero deficitario financieramente (FIN-F04-02 <= 2). Popularidad no equivale a rentabilidad.',
      questions: ['aud_f04_01', 'fin_f04_02'],
      conditions: [
        {
          kind: 'points',
          question: 'aud_f04_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'fin_f04_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'OPO-F04-01',
      type: 'IMPROVEMENT',
      mode: 'ALL',
      description:
        'Oportunidad de mejora economica: ajustar precios/zonas VIP, topar costos de cartel/produccion y fortalecer patrocinios cobrados en futuras ediciones.',
      questions: ['aud_f04_01', 'fin_f04_02'],
      conditions: [
        {
          kind: 'points',
          question: 'aud_f04_01',
          axis: 'MATURITY',
          operator: 'GTE',
          value: 4,
        },
        {
          kind: 'points',
          question: 'fin_f04_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
      ],
    },
    {
      code: 'KO-F04-FIN-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'FIN-F04-01 <= 1 y FIN-F04-02 <= 1 (sin presupuesto/breakeven e iliquidez o perdida severa).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'fin_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
        {
          kind: 'points',
          question: 'fin_f04_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F04-OPE-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'OPE-F04-01 <= 1 (sin venue o plan minimo de produccion y seguridad).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'ope_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F04-LEG-01',
      type: 'KO',
      mode: 'ALL',
      description:
        'LEG-F04-01 <= 1 (sin contratos minimos con cartel o venue).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f04_01',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 1,
        },
      ],
    },
    {
      code: 'KO-F04-LEG-02',
      type: 'KO',
      mode: 'ALL',
      description:
        'LEG-F04-02 <= 2 Y campo factual permisos_criticos_pendientes_cerca_fecha == true (evento proximo/inminente).',
      questions: [],
      conditions: [
        {
          kind: 'points',
          question: 'leg_f04_02',
          axis: 'MATURITY',
          operator: 'LTE',
          value: 2,
        },
        {
          kind: 'fact',
          question: 'leg_f04_02',
          field: 'permisos_criticos_pendientes_cerca_fecha',
          value: true,
        },
      ],
    },
  ],
};
