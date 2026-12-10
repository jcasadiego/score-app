import {
  SAMPLE_LEVEL_EVIDENCE,
  SAMPLE_LEVELS,
  SAMPLE_PREFIX,
  SAMPLE_QUESTIONNAIRE,
  sampleDataAllowed,
} from '../../prisma/sample-questionnaire';
import { sampleWeights } from '../../prisma/sample-rule-set';
import { SAMPLE_SCORED_QUESTIONS } from '../../prisma/sample-scoring-bank';
import {
  DiagnosticFamily,
  EvidenceLevel,
  QuestionType,
} from '../../generated/prisma/enums';
import {
  CODE_MAX,
  CODE_PATTERN,
  HELP_TEXT_MAX,
  OPTION_TEXT_MAX,
  QUESTION_TEXT_MAX,
} from './dto/limits';
import {
  questionIssues,
  scoringIssues,
  type QuestionShape,
} from './questionnaire-rules';

describe('cuestionario de prueba', () => {
  const families = Object.entries(SAMPLE_QUESTIONNAIRE);

  it('cubre las cuatro familias', () => {
    expect(families.map(([family]) => family).sort()).toEqual([
      'B2B',
      'CATALOG',
      'EVENT',
      'PROJECT',
    ]);
  });

  it('Proyecto tiene una pregunta de texto libre con voz, para probar P3 en QA', () => {
    const voice = SAMPLE_QUESTIONNAIRE.PROJECT.filter((q) => q.allowsVoice);
    expect(voice.map((q) => [q.code, q.type])).toEqual([
      ['revenue_plan', 'FREE_TEXT'],
    ]);
  });

  it.each(families)(
    '%s: 5-6 preguntas válidas que mezclan los tres tipos',
    (_, questions) => {
      expect(questions.length).toBeGreaterThanOrEqual(5);
      expect(questions.length).toBeLessThanOrEqual(6);
      expect(new Set(questions.map((q) => q.type))).toEqual(
        new Set(Object.values(QuestionType)),
      );
      expect(new Set(questions.map((q) => q.code)).size).toBe(questions.length);

      for (const question of questions) {
        const options = (question.options ?? []).map(([value, text]) => ({
          value,
          text,
        }));
        expect(questionIssues({ ...question, options })).toEqual([]);
        expect(question.code).toMatch(CODE_PATTERN);
        expect(question.code.length).toBeLessThanOrEqual(CODE_MAX);
        expect((SAMPLE_PREFIX + question.text).length).toBeLessThanOrEqual(
          QUESTION_TEXT_MAX,
        );
        expect(question.helpText.length).toBeGreaterThan(0);
        expect(question.helpText.length).toBeLessThanOrEqual(HELP_TEXT_MAX);
        for (const { value, text } of options) {
          expect(value).toMatch(CODE_PATTERN);
          expect(text.length).toBeLessThanOrEqual(OPTION_TEXT_MAX);
        }
      }
    },
  );
});

describe('puntaje del cuestionario de prueba (PF-98)', () => {
  const families = Object.entries(SAMPLE_SCORED_QUESTIONS) as [
    DiagnosticFamily,
    (typeof SAMPLE_SCORED_QUESTIONS)[keyof typeof SAMPLE_SCORED_QUESTIONS],
  ][];

  it.each(families)(
    '%s: preguntas puntuables completas que cubren los pesos de ejemplo',
    (family, scored) => {
      const informative = SAMPLE_QUESTIONNAIRE[family].map((question) => ({
        ...question,
        options: (question.options ?? []).map(([value]) => ({ value })),
      }));
      const questions: QuestionShape[] = scored.map((question) => ({
        code: question.code,
        type: QuestionType.SINGLE_CHOICE,
        dimension: question.dimension,
        axes: question.axes,
        options: SAMPLE_LEVELS.map(([value, , points]) => ({
          value,
          evidence: SAMPLE_LEVEL_EVIDENCE as EvidenceLevel,
          scores: question.axes.map((axis) => ({ axis, points })),
        })),
      }));

      const codes = [...informative, ...questions].map((q) => q.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const question of questions) {
        expect(questionIssues(question)).toEqual([]);
        expect(question.code).toMatch(CODE_PATTERN);
        expect((SAMPLE_PREFIX + scored[0].text).length).toBeLessThanOrEqual(
          QUESTION_TEXT_MAX,
        );
      }
      expect(
        scoringIssues(family, [...informative, ...questions], sampleWeights()),
      ).toEqual([]);
    },
  );
});

describe('sampleDataAllowed', () => {
  it.each([
    [{ NODE_ENV: 'development' }, true],
    [{ NODE_ENV: 'test' }, false],
    [{ NODE_ENV: 'production' }, false],
    [{ NODE_ENV: 'production', APP_ENV: 'qa' }, true],
    [{ NODE_ENV: 'production', APP_ENV: 'production' }, false],
    [{ NODE_ENV: 'development', APP_ENV: 'production' }, false],
    [{ NODE_ENV: 'development', APP_ENV: 'development' }, true],
  ])('%o → %s', (env, allowed) => {
    expect(sampleDataAllowed(env as NodeJS.ProcessEnv)).toBe(allowed);
  });
});
