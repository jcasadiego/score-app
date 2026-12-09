import {
  DiagnosticFamily,
  EvidenceLevel,
  FactCode,
  QuestionType,
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../generated/prisma/enums';
import {
  publicationIssues,
  questionIssues,
  scoringIssues,
  type OptionShape,
  type QuestionShape,
} from './questionnaire-rules';

const choice = (
  values: string[],
  type: QuestionType = QuestionType.SINGLE_CHOICE,
) => ({
  code: 'q',
  type,
  options: values.map((value) => ({ value })),
});

const codes = (issues: { code?: string }[]) => issues.map((i) => i.code);

describe('questionIssues', () => {
  it('acepta una selección con dos opciones distintas', () => {
    expect(questionIssues(choice(['a', 'b']))).toEqual([]);
    expect(
      questionIssues(choice(['a', 'b'], QuestionType.MULTIPLE_CHOICE)),
    ).toEqual([]);
  });

  it('exige al menos dos opciones en una selección', () => {
    expect(codes(questionIssues(choice(['a'])))).toEqual([
      'NOT_ENOUGH_OPTIONS',
    ]);
    expect(codes(questionIssues(choice([])))).toEqual(['NOT_ENOUGH_OPTIONS']);
  });

  it('no admite largo máximo en una selección', () => {
    expect(
      codes(questionIssues({ ...choice(['a', 'b']), maxLength: 10 })),
    ).toEqual(['MAX_LENGTH_NOT_ALLOWED']);
  });

  it('solo el texto libre acepta voz', () => {
    expect(
      codes(questionIssues({ ...choice(['a', 'b']), allowsVoice: true })),
    ).toEqual(['VOICE_NOT_ALLOWED']);
    expect(
      questionIssues({
        code: 'f',
        type: QuestionType.FREE_TEXT,
        maxLength: 100,
        allowsVoice: true,
        options: [],
      }),
    ).toEqual([]);
  });

  it('detecta valores repetidos', () => {
    expect(codes(questionIssues(choice(['a', 'b', 'a'])))).toEqual([
      'DUPLICATE_OPTION_VALUE',
    ]);
  });

  it('texto libre: largo máximo obligatorio y sin opciones', () => {
    const freeText = { code: 'f', type: QuestionType.FREE_TEXT, options: [] };
    expect(questionIssues({ ...freeText, maxLength: 100 })).toEqual([]);
    expect(codes(questionIssues(freeText))).toEqual(['MAX_LENGTH_REQUIRED']);
    expect(
      codes(
        questionIssues({
          ...freeText,
          maxLength: 100,
          options: [{ value: 'a' }],
        }),
      ),
    ).toEqual(['FREE_TEXT_WITH_OPTIONS']);
  });

  it('antepone el campo cuando se le indica', () => {
    expect(questionIssues(choice(['a']), 'questions[2]')[0].field).toBe(
      'questions[2].options',
    );
  });
});

describe('publicationIssues', () => {
  it('exige al menos una pregunta', () => {
    expect(codes(publicationIssues([]))).toEqual(['NO_QUESTIONS']);
  });

  it('lista los problemas de cada pregunta con su posición', () => {
    const issues = publicationIssues([choice(['a', 'b']), choice(['a'])]);
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'questions[1].options',
        code: 'NOT_ENOUGH_OPTIONS',
      }),
    ]);
  });

  it('vacío si está lista', () => {
    expect(publicationIssues([choice(['a', 'b'])])).toEqual([]);
  });
});

describe('puntaje de una pregunta (PF-98)', () => {
  const scored = (
    over: Partial<QuestionShape> = {},
    option: Partial<OptionShape> = {},
  ): QuestionShape => ({
    code: 'q',
    type: QuestionType.SINGLE_CHOICE,
    dimension: ScoringDimension.FINANCE,
    axes: [ScoringAxis.MATURITY],
    options: ['a', 'b'].map((value) => ({
      value,
      evidence: EvidenceLevel.E3,
      scores: [{ axis: ScoringAxis.MATURITY, points: 3 }],
      ...option,
    })),
    ...over,
  });

  it('acepta una pregunta puntuable completa o a medio cargar', () => {
    expect(questionIssues(scored())).toEqual([]);
    expect(questionIssues(scored({}, { evidence: null, scores: [] }))).toEqual(
      [],
    );
  });

  it('el texto libre nunca suma a una dimensión', () => {
    expect(
      codes(
        questionIssues({
          code: 'q',
          type: QuestionType.FREE_TEXT,
          maxLength: 100,
          dimension: ScoringDimension.DATA,
          options: [],
        }),
      ),
    ).toEqual(['SCORING_NOT_ALLOWED']);
  });

  it('una pregunta informativa no lleva ejes, puntos ni evidencia', () => {
    expect(codes(questionIssues(scored({ dimension: null })))).toEqual([
      'SCORING_WITHOUT_DIMENSION',
    ]);
    expect(
      codes(
        questionIssues(
          scored({ dimension: null, axes: [] }, { scores: [], evidence: null }),
        ),
      ),
    ).toEqual([]);
  });

  it('certeza, "No sé" y "No aplica" solo en una pregunta puntuable (PF-106)', () => {
    const states = {
      asksCertainty: true,
      allowsUnknown: true,
      allowsNotApplicable: true,
    };
    expect(questionIssues(scored(states))).toEqual([]);
    for (const flag of Object.keys(states)) {
      expect(
        codes(
          questionIssues(
            scored(
              { dimension: null, axes: [], [flag]: true },
              { scores: [], evidence: null },
            ),
          ),
        ),
      ).toEqual(['SCORING_WITHOUT_DIMENSION']);
    }
    expect(
      codes(
        questionIssues({
          code: 'q',
          type: QuestionType.FREE_TEXT,
          maxLength: 100,
          allowsUnknown: true,
          options: [],
        }),
      ),
    ).toEqual(['SCORING_NOT_ALLOWED']);
  });

  it('el hecho va con su texto y solo en una pregunta puntuable (PF-107)', () => {
    const fact = {
      factCode: FactCode.ACTIVE_INCOME_REPERTOIRE,
      factPrompt: '¿El repertorio genera ingresos hoy?',
    };
    expect(questionIssues(scored(fact))).toEqual([]);
    expect(
      codes(questionIssues(scored({ ...fact, factPrompt: '  ' }))),
    ).toEqual(['FACT_INCOMPLETE']);
    expect(
      codes(questionIssues(scored({ factPrompt: fact.factPrompt }))),
    ).toEqual(['FACT_INCOMPLETE']);
    expect(
      codes(
        questionIssues(
          scored(
            { ...fact, dimension: null, axes: [] },
            { scores: [], evidence: null },
          ),
        ),
      ),
    ).toEqual(['SCORING_WITHOUT_DIMENSION']);
  });

  it('los puntos son de los ejes de la pregunta, sin repetir', () => {
    expect(
      codes(
        questionIssues(
          scored({}, { scores: [{ axis: ScoringAxis.POTENTIAL, points: 2 }] }),
        ),
      ),
    ).toEqual(['SCORE_AXIS_NOT_IN_QUESTION', 'SCORE_AXIS_NOT_IN_QUESTION']);
    expect(
      codes(
        questionIssues(
          scored(
            {},
            {
              scores: [
                { axis: ScoringAxis.MATURITY, points: 2 },
                { axis: ScoringAxis.MATURITY, points: 3 },
              ],
            },
          ),
        ),
      ),
    ).toEqual(['DUPLICATE_AXIS', 'DUPLICATE_AXIS']);
  });
});

describe('scoringIssues', () => {
  const weight = (
    profile: ScoringProfile,
    axis: ScoringAxis,
    dimension: ScoringDimension,
    value: number,
  ) => ({ profile, axis, dimension, value });

  const finance = (axes: ScoringAxis[], option: Partial<OptionShape> = {}) => ({
    code: 'fin',
    type: QuestionType.SINGLE_CHOICE,
    dimension: ScoringDimension.FINANCE,
    axes,
    options: [
      {
        value: 'a',
        evidence: EvidenceLevel.E3,
        scores: axes.map((axis) => ({ axis, points: 4 })),
        ...option,
      },
    ],
  });

  it('sin pesos activos solo exige preguntas completas', () => {
    expect(
      scoringIssues(
        DiagnosticFamily.PROJECT,
        [finance([ScoringAxis.MATURITY])],
        [],
      ),
    ).toEqual([]);
  });

  it('exige eje, puntos en cada eje y evidencia', () => {
    expect(
      codes(scoringIssues(DiagnosticFamily.PROJECT, [finance([])], [])),
    ).toEqual(['AXIS_REQUIRED']);
    expect(
      codes(
        scoringIssues(
          DiagnosticFamily.PROJECT,
          [
            finance([ScoringAxis.MATURITY, ScoringAxis.POTENTIAL], {
              evidence: null,
              scores: [{ axis: ScoringAxis.MATURITY, points: 2 }],
            }),
          ],
          [],
        ),
      ),
    ).toEqual(['POINTS_REQUIRED', 'EVIDENCE_REQUIRED']);
  });

  it('las preguntas informativas no cuentan', () => {
    expect(
      scoringIssues(
        DiagnosticFamily.PROJECT,
        [{ code: 'i', type: QuestionType.SINGLE_CHOICE, options: [] }],
        [],
      ),
    ).toEqual([]);
  });

  it('toda dimensión con peso en un eje tiene una pregunta en ese eje', () => {
    const weights = [
      weight(
        ScoringProfile.PROJECT,
        ScoringAxis.MATURITY,
        ScoringDimension.FINANCE,
        60,
      ),
      weight(
        ScoringProfile.PROJECT,
        ScoringAxis.MATURITY,
        ScoringDimension.LEGAL,
        40,
      ),
      weight(
        ScoringProfile.PROJECT,
        ScoringAxis.POTENTIAL,
        ScoringDimension.DATA,
        0,
      ),
      // De otro perfil: no aplica a PROJECT.
      weight(
        ScoringProfile.EVENT,
        ScoringAxis.MATURITY,
        ScoringDimension.MARKET,
        100,
      ),
    ];
    const issues = scoringIssues(
      DiagnosticFamily.PROJECT,
      [finance([ScoringAxis.MATURITY])],
      weights,
    );
    expect(issues.map((i) => [i.code, i.field])).toEqual([
      ['DIMENSION_NOT_COVERED', 'PROJECT.MATURITY.LEGAL'],
    ]);
  });

  it('B2B se valida contra los pesos de empresa y de profesional', () => {
    const weights = [
      weight(
        ScoringProfile.B2B_COMPANY,
        ScoringAxis.MATURITY,
        ScoringDimension.FINANCE,
        100,
      ),
      weight(
        ScoringProfile.B2B_PROFESSIONAL,
        ScoringAxis.POTENTIAL,
        ScoringDimension.FINANCE,
        100,
      ),
    ];
    const issues = scoringIssues(
      DiagnosticFamily.B2B,
      [finance([ScoringAxis.MATURITY])],
      weights,
    );
    expect(issues.map((i) => i.field)).toEqual([
      'B2B_PROFESSIONAL.POTENTIAL.FINANCE',
    ]);
  });
});
