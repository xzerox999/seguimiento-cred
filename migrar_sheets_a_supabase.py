"""
SCRIPT DE MIGRACIÓN: GOOGLE SHEETS -> SUPABASE (PostgreSQL)
------------------------------------------------------------------
Descarga todos los datos reales actuales del Google Sheet de
IPRESS SAN SEBASTIÁN (pacientes, seguimiento_cred, seguimiento_anemia)
y los inserta en Supabase sin duplicados (upsert en lotes de 200).

Uso:
  1. Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY abajo (o en variables de entorno).
  2. Ejecuta:  python migrar_sheets_a_supabase.py
  * NOTA: Nunca subas tu SERVICE_ROLE_KEY a GitHub.
"""

import json
import os
import re
import urllib.request
from datetime import datetime

# 1. URL actual de tu API de Google Apps Script (de donde se leen los datos reales)
GOOGLE_API_URL = "https://script.google.com/macros/s/AKfycbwBJhO80aV4gO1CkuprApn-TlDdh6_QCn9GKY7e7nv1fwiwIQdHgVMRzwS8a2Ix9a0DjQ/exec"

# 2. Credenciales de Supabase (reemplazar antes de ejecutar o usar variables de entorno)
SUPABASE_URL = os.environ.get("SUPABASE_URL", "PEGA_AQUI_TU_SUPABASE_URL").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "PEGA_AQUI_TU_SERVICE_ROLE_KEY")
RENIPRESS_SAN_SEBASTIAN = "00002301"


def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "CRED-Migrator/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))


def supabase_request(method, path, payload=None, extra_headers=None):
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=120) as resp:
        text = resp.read().decode("utf-8")
        return json.loads(text) if text else None


def unpack_rows(raw):
    if not raw:
        return []
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict) and "headers" in raw and "rows" in raw:
        headers = raw["headers"]
        out = []
        for r in raw["rows"]:
            obj = {}
            for i, h in enumerate(headers):
                obj[h] = r[i] if i < len(r) else ""
            out.append(obj)
        return out
    return []


def clean_date(val):
    if not val:
        return None
    s = str(val).strip()
    if s in ("", "None", "null", "0", "0.0", "#REF!", "#NAME?"):
        return None
    s = s.split("T")[0].split(" ")[0]
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    for fmt in ("%d/%m/%Y", "%m/%d/%Y"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def clean_num(val):
    if val is None or str(val).strip() == "":
        return None
    try:
        return float(str(val).replace(",", "."))
    except ValueError:
        return None


def clean_int(val):
    n = clean_num(val)
    return int(round(n)) if n is not None else None


def chunked(lst, size=200):
    for i in range(0, len(lst), size):
        yield lst[i : i + size]


def main():
    if "PEGA_AQUI" in SUPABASE_URL or "PEGA_AQUI" in SUPABASE_SERVICE_ROLE_KEY:
        print("ERROR: Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY antes de ejecutar.")
        return

    print("1) Obteniendo ID de IPRESS San Sebastián en Supabase...")
    eess_rows = supabase_request(
        "GET",
        f"establecimientos?codigo_renipress=eq.{RENIPRESS_SAN_SEBASTIAN}&select=id,nombre",
    )
    if not eess_rows:
        print("ERROR: No existe IPRESS San Sebastián. Ejecuta primero supabase_schema.sql.")
        return
    eess_id = eess_rows[0]["id"]
    print(f"   -> {eess_rows[0]['nombre']} (id={eess_id})")

    print("2) Descargando pacientes desde Google Sheets...")
    p_res = fetch_json(f"{GOOGLE_API_URL}?action=getPacientes")
    raw_pacientes = unpack_rows(p_res.get("pacientes"))
    print(f"   -> {len(raw_pacientes)} pacientes descargados.")

    print("3) Descargando seguimiento CRED desde Google Sheets (por bloques)...")
    raw_cred = []
    chunk = 1
    while True:
        res = fetch_json(f"{GOOGLE_API_URL}?action=getSeguimientoCred&chunk={chunk}&chunkSize=5000")
        block = res.get("seguimientoCred", {})
        rows = unpack_rows(block)
        raw_cred.extend(rows)
        if not block.get("hasMore"):
            break
        chunk += 1
    print(f"   -> {len(raw_cred)} registros CRED descargados.")

    print("4) Descargando seguimiento Anemia desde Google Sheets...")
    a_res = fetch_json(f"{GOOGLE_API_URL}?action=getSeguimientoAnemia")
    raw_anemia = unpack_rows(a_res.get("seguimientoAnemia"))
    print(f"   -> {len(raw_anemia)} registros Anemia descargados.")

    # Transformar pacientes (evitar duplicados por id)
    pacientes_map = {}
    for p in raw_pacientes:
        pid = str(p.get("id", "")).strip()
        nombres = str(p.get("nombres", "")).strip()
        if not pid or not nombres:
            continue
        tipo = str(p.get("tipo_seguimiento", "termino")).strip().lower()
        if tipo not in ("termino", "bpn"):
            tipo = "termino"
        sexo = str(p.get("sexo", "")).strip().upper()
        if sexo not in ("M", "F"):
            sexo = ""
        pacientes_map[pid] = {
            "id": pid,
            "eess_id": eess_id,
            "hc": str(p.get("hc", "")).strip(),
            "tipo_doc": str(p.get("tipo_doc", "DNI")).strip() or "DNI",
            "nombres": nombres,
            "sexo": sexo,
            "peso_nacer": clean_num(p.get("peso_nacer")),
            "sem_gest": clean_int(p.get("sem_gest")),
            "fecha_nacimiento": clean_date(p.get("fecha_nacimiento")),
            "distrito": str(p.get("distrito", "SAN SEBASTIAN")).strip() or "SAN SEBASTIAN",
            "comunidad": str(p.get("comunidad", "")).strip(),
            "dni_madre": str(p.get("dni_madre", "")).strip(),
            "nombres_madre": str(p.get("nombres_madre", "")).strip(),
            "celular_madre": str(p.get("celular_madre", "")).strip(),
            "tipo_seguimiento": tipo,
        }

    pacientes_list = list(pacientes_map.values())
    valid_ids = set(pacientes_map.keys())
    print(f"5) Subiendo {len(pacientes_list)} pacientes a Supabase...")
    for batch in chunked(pacientes_list, 200):
        supabase_request(
            "POST",
            "pacientes?on_conflict=id",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )

    # Transformar CRED (deduplicar por dni_paciente + mes_control + actividad)
    cred_map = {}
    for s in raw_cred:
        dni = str(s.get("dni_paciente", "")).strip()
        mes = str(s.get("mes_control", "RN")).strip() or "RN"
        act = str(s.get("actividad", "")).strip()
        if not dni or dni not in valid_ids or not act:
            continue
        f_real = clean_date(s.get("fecha_realizada"))
        valor = str(s.get("valor", "")).strip()
        if not f_real and not valor:
            continue
        cred_map[(dni, mes, act)] = {
            "dni_paciente": dni,
            "eess_atencion_id": eess_id,
            "mes_control": mes,
            "actividad": act,
            "fecha_programada": clean_date(s.get("fecha_programada")),
            "fecha_realizada": f_real,
            "valor": valor,
            "observacion": str(s.get("observacion", "")).strip(),
            "registrado_por": "migracion_sheets",
        }

    cred_list = list(cred_map.values())
    print(f"6) Subiendo {len(cred_list)} registros CRED a Supabase...")
    for i, batch in enumerate(chunked(cred_list, 250), 1):
        supabase_request(
            "POST",
            "seguimiento_cred?on_conflict=dni_paciente,mes_control,actividad",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
        if i % 10 == 0:
            print(f"   ... {i * 250} registros CRED procesados")

    # Transformar Anemia
    anemia_map = {}
    for s in raw_anemia:
        dni = str(s.get("dni_paciente", "")).strip()
        fase = str(s.get("fase", "")).strip()
        ciclo = str(s.get("ciclo", "")).strip()
        act = str(s.get("actividad", "")).strip()
        if not dni or dni not in valid_ids or not fase or not ciclo or not act:
            continue
        f_real = clean_date(s.get("fecha_realizada"))
        valor = str(s.get("valor", "")).strip()
        if not f_real and not valor:
            continue
        anemia_map[(dni, fase, ciclo, act)] = {
            "dni_paciente": dni,
            "eess_atencion_id": eess_id,
            "fase": fase,
            "ciclo": ciclo,
            "actividad": act,
            "fecha_programada": clean_date(s.get("fecha_programada")),
            "fecha_realizada": f_real,
            "valor": valor,
            "observacion": str(s.get("observacion", "")).strip(),
            "registrado_por": "migracion_sheets",
        }

    anemia_list = list(anemia_map.values())
    print(f"7) Subiendo {len(anemia_list)} registros Anemia a Supabase...")
    for batch in chunked(anemia_list, 250):
        supabase_request(
            "POST",
            "seguimiento_anemia?on_conflict=dni_paciente,fase,ciclo,actividad",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )

    print("\n============================================================")
    print("MIGRACIÓN COMPLETADA CON ÉXITO")
    print(f"  Pacientes: {len(pacientes_list)}")
    print(f"  CRED:      {len(cred_list)}")
    print(f"  Anemia:    {len(anemia_list)}")
    print("============================================================")


if __name__ == "__main__":
    main()
