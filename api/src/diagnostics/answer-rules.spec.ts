import {
  AnswerCertainty,
  AnswerKind,
  FactValue,
  QuestionType,
} from '../../generated/prisma/enums';
import { validateAnswer } from './answer-rules';

const noStates = {
  asksCertainty: false,
  allowsUnknown: false,
  allowsNotApplicable: false,
  factCode: null,
};
const options = [{ id: 'o1' }, { id: 'o2' }, { id: 'o3' }];
const single = {
  type: QuestionType.SINGLE_CHOICE,
  maxLength: null,
  options,
  ...noStates,
};
const multiple = {
  type: QuestionType.MULTIPLE_CHOICE,
  maxLength: null,
  options,
  ...noStates,
};
const freeText = {
  type: QuestionType.FREE_TEXT,
  maxLength: 10,
  options: [],
  ...noStates,
};
/** Pregunta puntuable con certeza, "No sé" y "No aplica" (PF-106). */
const withStates = {
  ...single,
  asksCertainty: true,
  allowsUnknown: true,
  allowsNotApplicable: true,
};
const plain = { kind: AnswerKind.ANSWERED, certainty: null, fact: null };

describe('validateAnswer', () => {
  it('guarda el texto libre recortado', () => {
    expect(validateAnswer(freeText, { text: '  hola  ' })).toEqual({
      answer: { textValue: 'hola', optionIds: [], ...plain },
    });
  });

  it('rechaza un texto más largo que el máximo de la pregunta', () => {
    expect(validateAnswer(freeText, { text: 'x'.repeat(11) })).toHaveProperty(
      'errors',
    );
  });

  it('rechaza un texto vacío y opciones en una pregunta de texto', () => {
    expect(validateAnswer(freeText, { text: '   ' })).toHaveProperty('errors');
    expect(
      validateAnswer(freeText, { text: 'ok', optionIds: ['o1'] }),
    ).toHaveProperty('errors');
  });

  it('la selección única acepta una sola opción', () => {
    expect(validateAnswer(single, { optionIds: ['o1'] })).toEqual({
      answer: { textValue: null, optionIds: ['o1'], ...plain },
    });
    expect(validateAnswer(single, { optionIds: ['o1', 'o2'] })).toHaveProperty(
      'errors',
    );
  });

  it('la selección múltiple acepta varias, sin repetir', () => {
    expect(validateAnswer(multiple, { optionIds: ['o1', 'o3', 'o1'] })).toEqual(
      { answer: { textValue: null, optionIds: ['o1', 'o3'], ...plain } },
    );
  });

  it('rechaza opciones de otra pregunta, ninguna opción o texto', () => {
    expect(validateAnswer(multiple, { optionIds: ['otra'] })).toHaveProperty(
      'errors',
    );
    expect(validateAnswer(multiple, { optionIds: [] })).toHaveProperty(
      'errors',
    );
    expect(validateAnswer(single, { text: 'x' })).toHaveProperty('errors');
  });

  describe('estado y certeza (PF-106)', () => {
    it('guarda la certeza de una opción elegida', () => {
      expect(
        validateAnswer(withStates, {
          optionIds: ['o1'],
          certainty: AnswerCertainty.APPROXIMATE,
        }),
      ).toEqual({
        answer: {
          textValue: null,
          optionIds: ['o1'],
          kind: AnswerKind.ANSWERED,
          certainty: AnswerCertainty.APPROXIMATE,
          fact: null,
        },
      });
    });

    it('exige la certeza si la pregunta la pide (422)', () => {
      expect(validateAnswer(withStates, { optionIds: ['o1'] })).toMatchObject({
        status: 422,
        errors: [{ field: 'certainty', code: 'CERTAINTY_REQUIRED' }],
      });
    });

    it('rechaza certeza, "No sé" y "No aplica" donde la pregunta no los ofrece', () => {
      expect(
        validateAnswer(single, {
          optionIds: ['o1'],
          certainty: AnswerCertainty.SURE,
        }),
      ).toMatchObject({
        status: 422,
        errors: [{ code: 'CERTAINTY_NOT_ALLOWED' }],
      });
      expect(
        validateAnswer(single, { kind: AnswerKind.UNKNOWN_FACT }),
      ).toMatchObject({
        status: 422,
        errors: [{ code: 'UNKNOWN_NOT_ALLOWED' }],
      });
      expect(
        validateAnswer(single, { kind: AnswerKind.CONFIRMED_ABSENCE }),
      ).toMatchObject({
        status: 422,
        errors: [{ code: 'UNKNOWN_NOT_ALLOWED' }],
      });
      expect(
        validateAnswer(single, { kind: AnswerKind.NOT_APPLICABLE }),
      ).toMatchObject({
        status: 422,
        errors: [{ code: 'NOT_APPLICABLE_NOT_ALLOWED' }],
      });
    });

    it.each([
      AnswerKind.UNKNOWN_FACT,
      AnswerKind.CONFIRMED_ABSENCE,
      AnswerKind.NOT_APPLICABLE,
    ])('%s se guarda sin opciones, texto ni certeza', (kind) => {
      expect(validateAnswer(withStates, { kind })).toEqual({
        answer: {
          textValue: null,
          optionIds: [],
          kind,
          certainty: null,
          fact: null,
        },
      });
    });

    it('"No sé" o "No aplica" no llevan opciones (400) ni certeza (422)', () => {
      expect(
        validateAnswer(withStates, {
          kind: AnswerKind.UNKNOWN_FACT,
          optionIds: ['o1'],
        }),
      ).toMatchObject({ status: 400 });
      expect(
        validateAnswer(withStates, {
          kind: AnswerKind.NOT_APPLICABLE,
          certainty: AnswerCertainty.SURE,
        }),
      ).toMatchObject({
        status: 422,
        errors: [{ code: 'CERTAINTY_NOT_ALLOWED' }],
      });
    });
  });

  describe('hecho de la pregunta (PF-107)', () => {
    const withFact = { ...withStates, factCode: 'ACTIVE_INCOME_REPERTOIRE' };

    it.each([FactValue.YES, FactValue.NO, FactValue.UNKNOWN])(
      'guarda %s junto a la opción elegida',
      (fact) => {
        expect(
          validateAnswer(withFact, {
            optionIds: ['o1'],
            certainty: AnswerCertainty.SURE,
            fact,
          }),
        ).toEqual({
          answer: {
            textValue: null,
            optionIds: ['o1'],
            kind: AnswerKind.ANSWERED,
            certainty: AnswerCertainty.SURE,
            fact,
          },
        });
      },
    );

    it('omitido queda sin valor', () => {
      expect(
        validateAnswer(withFact, {
          optionIds: ['o1'],
          certainty: AnswerCertainty.SURE,
        }),
      ).toMatchObject({ answer: { fact: null } });
    });

    it('rechaza el hecho en una pregunta que no lo recoge (422)', () => {
      expect(
        validateAnswer(single, { optionIds: ['o1'], fact: FactValue.YES }),
      ).toMatchObject({ status: 422, errors: [{ code: 'FACT_NOT_ALLOWED' }] });
    });

    it('rechaza el hecho sin opción elegida (422)', () => {
      expect(
        validateAnswer(withFact, {
          kind: AnswerKind.UNKNOWN_FACT,
          fact: FactValue.YES,
        }),
      ).toMatchObject({ status: 422, errors: [{ code: 'FACT_NOT_ALLOWED' }] });
    });
  });
});
