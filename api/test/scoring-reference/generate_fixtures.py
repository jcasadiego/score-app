"""Genera los fixtures de equivalencia del motor interno (PF-97).

Uso manual, nunca en CI ni en el build (la API no depende de Python):

    python3 -I api/test/scoring-reference/generate_fixtures.py <ruta a score-next/experimental>

Corre el núcleo de referencia (`nucleo_comun`) sobre los casos ficticios de cada
familia y guarda, por caso, la entrada ya normalizada como la recibe el motor
interno (dimensión, ejes, puntos y evidencia efectiva por pregunta) y lo que
calculó la referencia. No copia títulos de preguntas ni textos de los casos.
"""

from __future__ import annotations

import glob
import json
import sys
from pathlib import Path

DIMENSIONS = {
    "estrategia": "STRATEGY",
    "producto": "PRODUCT",
    "operaciones": "OPERATIONS",
    "finanzas": "FINANCE",
    "legal": "LEGAL",
    "mercado": "MARKET",
    "audiencia": "AUDIENCE",
    "relacional": "RELATIONSHIPS",
    "datos": "DATA",
    "ingresos": "REVENUE",
}
AXES = {"madurez": "MATURITY", "potencial": "POTENTIAL"}
CONFIGS = {
    "f01": [("PROJECT", "f01_metodologia_experimental.json", None)],
    "f02": [
        ("B2B_COMPANY", "f02_empresa_metodologia_experimental.json", "F02-empresa"),
        ("B2B_PROFESSIONAL", "f02_profesional_metodologia_experimental.json", "F02-profesional"),
    ],
    "f03": [("CATALOG", "f03_metodologia_experimental.json", None)],
    "f04": [("EVENT", "f04_metodologia_experimental.json", None)],
}
RULE_GROUPS = {
    "alertas_coherencia": "COHERENCE",
    "alertas_riesgo": "RISK",
    "alertas_desempeno_economico": "ECONOMIC_PERFORMANCE",
    "oportunidades_mejora": "IMPROVEMENT",
}


def code(bank_id: str) -> str:
    """Mismo código que el cuestionario de prueba: `EST-F01-01` → `est_f01_01`."""
    return bank_id.lower().replace("-", "_")


def normalize(question: dict, answer: dict | None, observations: list) -> dict:
    from score_nucleo.calculo_ejes import extraer_puntaje_para_eje
    from score_nucleo.confianza import nivel_evidencia_efectivo

    axes = ["MATURITY", "POTENTIAL"] if question["eje"] == "ambos" else [AXES[question["eje"]]]
    points = {}
    applicable = True
    for axis_es, axis in AXES.items():
        if axis not in axes:
            continue
        value, status = extraer_puntaje_para_eje(answer, question["eje"], axis_es)
        if status == "no_aplica":
            applicable = False
        if value is not None:
            points[axis] = value
    evidence, _ = nivel_evidencia_efectivo(answer, observations)
    return {
        "questionCode": code(question["id"]),
        "dimension": DIMENSIONS[question["dimension"]],
        "axes": axes,
        "applicable": applicable,
        "points": points,
        "evidence": evidence,
    }


def axis_expected(result: dict) -> dict:
    cov = result["cobertura"]
    return {
        "score": result["puntaje_sin_redondeo"],
        "visibleScore": result["puntaje_visible_2_dec"],
        "level": result["nivel_provisional"],
        "nearBoundary": result["cerca_de_frontera"],
        "answered": cov["mediciones_respondidas"],
        "applicable": cov["mediciones_aplicables"],
        "questionCoveragePct": cov["cobertura_preguntas_pct"],
        "weightCoveragePct": cov["cobertura_peso_original_pct"],
        "sufficientCoverage": cov["cobertura_suficiente"],
        "dimensionsWithoutData": [DIMENSIONS[d] for d in cov["dimensiones_sin_datos"]],
        "dimensionsNotApplicable": [DIMENSIONS[d] for d in cov["dimensiones_no_aplicables"]],
        "criticalDimensionsWithoutData": [
            DIMENSIONS[d] for d in cov["dimensiones_criticas_sin_datos"]
        ],
        "dimensionAverages": {
            DIMENSIONS[d["dimension"]]: d["promedio_sin_redondeo"]
            for d in result["dimensiones"]
        },
    }


def main(root: Path) -> None:
    sys.path.insert(0, str(root / "nucleo_comun" / "src"))
    from score_nucleo import evaluar_expediente_multifamilia

    out_dir = Path(__file__).resolve().parent / "fixtures"
    out_dir.mkdir(exist_ok=True)
    for family, profiles in CONFIGS.items():
        for path in sorted(glob.glob(str(root / family / "casos_ficticios" / "caso_*.json"))):
            case = json.load(open(path, encoding="utf-8"))
            for profile, config_file, f02_profile in profiles:
                if f02_profile and case.get("modulo_0", {}).get("perfil_f02") != f02_profile:
                    continue
                config = json.load(open(root / family / "data" / config_file, encoding="utf-8"))
                result = evaluar_expediente_multifamilia(case, config)
                answers = case.get("respuestas", {})
                obs_by_q: dict[str, list] = {}
                for obs in case.get("observaciones_externas", []):
                    obs_by_q.setdefault(obs.get("pregunta_id"), []).append(obs)
                questions = [
                    normalize(q, answers.get(q["id"]), obs_by_q.get(q["id"], []))
                    for q in config["preguntas"]
                ]
                # `applicable` solo se escribe cuando es `false` (`no_aplica`).
                measurements = questions
                for q in measurements:
                    if q["applicable"]:
                        del q["applicable"]
                facts = {
                    code(qid): {
                        k: v
                        for k, v in answer.items()
                        if isinstance(v, bool) and k != "admision_clara_ausencia"
                    }
                    for qid, answer in answers.items()
                }
                facts = {k: v for k, v in facts.items() if v}
                conf = result["confianza"]
                rules = []
                for key, kind in RULE_GROUPS.items():
                    rules += [{"code": a["codigo"], "type": kind} for a in result[key]]
                rules += [{"code": k["codigo"], "type": "KO"} for k in result["banderas_ko_pendientes"]]
                gap = result["alerta_brecha_madurez_potencial"]
                m, p = result["madurez"], result["potencial"]
                review = bool(
                    rules
                    or conf["alerta_sustento_debil"]
                    or m["cerca_de_frontera"]
                    or p["cerca_de_frontera"]
                    or not (m["cobertura"]["cobertura_suficiente"] and p["cobertura"]["cobertura_suficiente"])
                    or m["cobertura"]["dimensiones_criticas_sin_datos"]
                    or p["cobertura"]["dimensiones_criticas_sin_datos"]
                )
                fixture = {
                    "case": Path(path).stem,
                    "profile": profile,
                    "methodology": config["metadata"]["version_metodologia"],
                    "weights": [
                        {"dimension": DIMENSIONS[d["id"]], "axis": axis, "value": d[field]}
                        for d in config["dimensiones"]
                        for axis, field in (("MATURITY", "peso_madurez"), ("POTENTIAL", "peso_potencial"))
                    ],
                    "measurements": measurements,
                    "facts": facts,
                    "expected": {
                        "maturity": axis_expected(m),
                        "potential": axis_expected(p),
                        "confidence": {
                            "maturity": conf["confianza_madurez"],
                            "potential": conf["confianza_potencial"],
                            "general": conf["confianza_general"],
                            "band": conf["banda_general_experimental"],
                            "weakSupport": conf["alerta_sustento_debil"],
                        },
                        "rules": rules,
                        "axisGap": None
                        if gap is None
                        else {"difference": gap["diferencia_absoluta"], "direction": gap["direccion"]},
                        "humanReviewRequired": review,
                    },
                }
                target = out_dir / f"{Path(path).stem}.json"
                with open(target, "w", encoding="utf-8") as fh:
                    json.dump(fixture, fh, ensure_ascii=False, indent=2)
                    fh.write("\n")
                print(f"{target.name}: {profile}")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
