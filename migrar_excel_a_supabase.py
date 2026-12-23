"""
MIGRADOR RÁPIDO: CRED_DATABASE.xlsx -> SUPABASE (PostgreSQL)
------------------------------------------------------------------
Lee e:\\Otros\\cred\\CRED_DATABASE.xlsx y sube:
  - pacientes (convirtiendo peso de gramos -> kg y limpiando .0 en IDs)
  - seguimiento_cred
  - seguimiento_anemia
hacia IPRESS SAN SEBASTIAN (codigo_renipress = 00002301) en Supabase,
sin duplicados y sin guardar tu Secret Key en el archivo.

Uso en PowerShell:
  python e:\\Otros\\cred\\seguimiento-cred-supabase\\migrar_excel_a_supabase.py
"""

import getpass
import json
import os
import re
import urllib.error
import urllib.request
from datetime import datetime
import openpyxl

EXCEL_PATH = r"e:\Otros\cred\CRED_DATABASE.xlsx"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://xgzsbqffqyxhgvrbflyn.supabase.co").rstrip("/")
RENIPRESS_SAN_SEBASTIAN = "00002301"


def get_secret_key():
    key = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    if key:
        return key
    print("Pega tu 'Secret key' de Supabase (sb_secret_... o legacy service_role).")
    print("Por seguridad NO se guardará en ningún archivo ni se mostrará al pegar:")
    return getpass.getpass("Secret key: ").strip()


def supabase_request(secret_key, method, path, payload=None, extra_headers=None):
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            text = resp.read().decode("utf-8")
            return json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"HTTP {e.code} en {path}: {body}") from e


def clean_str(val):
    if val is None:
        return ""
    s = str(val).strip()
    if s in ("None", "null", "nan", "#REF!", "#NAME?"):
        return ""
    return s


def clean_id(val):
    if val is None:
        return ""
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    s = clean_str(val)
    if s.endswith(".0") and s[:-2].isdigit():
        return s[:-2]
    return s


def clean_date(val):
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.strftime("%Y-%m-%d")
    s = clean_str(val)
    if not s or s in ("0", "0.0", "00:00:00"):
        return None
    s = s.split("T")[0].split(" ")[0]
    if re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return s
    for fmt in ("%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def clean_num(val):
    s = clean_str(val)
    if not s:
        return None
    try:
        return float(s.replace(",", "."))
    except ValueError:
        return None


def clean_peso_kg(val):
    n = clean_num(val)
    if n is None or n <= 0:
        return None
    if n > 100:
        n = n / 1000.0
    if n >= 999:
        return None
    return round(n, 3)


def clean_int(val):
    n = clean_num(val)
    return int(round(n)) if n is not None else None


def chunked(lst, size=300):
    for i in range(0, len(lst), size):
        yield lst[i : i + size]


def read_sheet_dicts(wb, sheet_name):
    ws = wb[sheet_name]
    it = ws.iter_rows(values_only=True)
    raw_headers = next(it, None)
    if not raw_headers:
        return []
    headers = [str(h).strip() if h is not None else "" for h in raw_headers]
    out = []
    for row in it:
        if not any(cell is not None and str(cell).strip() != "" for cell in row):
            continue
        out.append({headers[i]: (row[i] if i < len(row) else None) for i in range(len(headers)) if headers[i]})
    return out


def main():
    if not os.path.exists(EXCEL_PATH):
        print(f"ERROR: No se encuentra {EXCEL_PATH}")
        return

    secret_key = get_secret_key()
    if not secret_key:
        print("ERROR: No se ingresó la Secret key.")
        return

    print("\n1) Verificando IPRESS SAN SEBASTIAN en Supabase...")
    rows = supabase_request(
        secret_key,
        "GET",
        f"establecimientos?codigo_renipress=eq.{RENIPRESS_SAN_SEBASTIAN}&select=id,nombre",
    )
    if not rows:
        print("ERROR: No existe IPRESS SAN SEBASTIAN (00002301) en la tabla 'establecimientos'.")
        return
    eess_id = rows[0]["id"]
    print(f"   -> OK: {rows[0]['nombre']} (id={eess_id})")

    print(f"\n2) Leyendo {EXCEL_PATH}...")
    wb = openpyxl.load_workbook(EXCEL_PATH, read_only=True, data_only=True)
    raw_pacientes = read_sheet_dicts(wb, "pacientes")
    raw_cred = read_sheet_dicts(wb, "seguimiento_cred")
    raw_anemia = read_sheet_dicts(wb, "seguimiento_anemia")
    wb.close()
    print(f"   -> Filas leídas: pacientes={len(raw_pacientes)}, cred={len(raw_cred)}, anemia={len(raw_anemia)}")

    # Pacientes
    pacientes_map = {}
    for p in raw_pacientes:
        pid = clean_id(p.get("id"))
        nombres = clean_str(p.get("nombres")).upper()
        if not pid or not nombres:
            continue
        tipo = clean_str(p.get("tipo_seguimiento")).lower()
        if tipo not in ("termino", "bpn"):
            tipo = "termino"
        sexo = clean_str(p.get("sexo")).upper()
        if sexo not in ("M", "F"):
            sexo = ""
        sem = clean_int(p.get("sem_gest"))
        if sem is not None and (sem < 20 or sem > 45):
            sem = None
        pacientes_map[pid] = {
            "id": pid,
            "eess_id": eess_id,
            "hc": clean_id(p.get("hc")),
            "tipo_doc": clean_str(p.get("tipo_doc")) or "DNI",
            "nombres": nombres,
            "sexo": sexo,
            "peso_nacer": clean_peso_kg(p.get("peso_nacer")),
            "sem_gest": sem,
            "fecha_nacimiento": clean_date(p.get("fecha_nacimiento")),
            "distrito": clean_str(p.get("distrito")).upper() or "SAN SEBASTIAN",
            "comunidad": clean_str(p.get("comunidad")),
            "dni_madre": clean_id(p.get("dni_madre")),
            "nombres_madre": clean_str(p.get("nombres_madre")).upper(),
            "celular_madre": clean_id(p.get("celular_madre")),
            "tipo_seguimiento": tipo,
        }

    pacientes_list = list(pacientes_map.values())
    valid_ids = set(pacientes_map.keys())
    print(f"\n3) Subiendo {len(pacientes_list)} pacientes únicos...")
    for batch in chunked(pacientes_list, 250):
        supabase_request(
            secret_key,
            "POST",
            "pacientes?on_conflict=id",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
    print("   -> Pacientes listos.")

    # Seguimiento CRED
    cred_map = {}
    skipped_orphan = 0
    for s in raw_cred:
        dni = clean_id(s.get("dni_paciente"))
        mes = clean_str(s.get("mes_control")) or "RN"
        act = clean_str(s.get("actividad"))
        if not dni or not act:
            continue
        if dni not in valid_ids:
            skipped_orphan += 1
            continue
        f_real = clean_date(s.get("fecha_realizada"))
        valor = clean_str(s.get("valor"))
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
            "observacion": clean_str(s.get("observacion")),
            "registrado_por": "migracion_excel",
        }

    cred_list = list(cred_map.values())
    print(f"\n4) Subiendo {len(cred_list)} registros CRED únicos (omitidos sin paciente: {skipped_orphan})...")
    done = 0
    for batch in chunked(cred_list, 300):
        supabase_request(
            secret_key,
            "POST",
            "seguimiento_cred?on_conflict=dni_paciente,mes_control,actividad",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
        done += len(batch)
        if done % 1500 == 0 or done == len(cred_list):
            print(f"   ... {done}/{len(cred_list)} subidos")

    # Seguimiento Anemia
    anemia_map = {}
    for s in raw_anemia:
        dni = clean_id(s.get("dni_paciente"))
        fase = clean_str(s.get("fase"))
        ciclo = clean_str(s.get("ciclo"))
        act = clean_str(s.get("actividad"))
        if not dni or dni not in valid_ids or not fase or not ciclo or not act:
            continue
        f_real = clean_date(s.get("fecha_realizada"))
        valor = clean_str(s.get("valor"))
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
            "observacion": clean_str(s.get("observacion")),
            "registrado_por": "migracion_excel",
        }

    anemia_list = list(anemia_map.values())
    print(f"\n5) Subiendo {len(anemia_list)} registros Anemia únicos...")
    for batch in chunked(anemia_list, 300):
        supabase_request(
            secret_key,
            "POST",
            "seguimiento_anemia?on_conflict=dni_paciente,fase,ciclo,actividad",
            batch,
            {"Prefer": "resolution=merge-duplicates,return=minimal"},
        )

    print("\n============================================================")
    print("¡MIGRACIÓN COMPLETA DESDE CRED_DATABASE.xlsx!")
    print(f"  Pacientes: {len(pacientes_list)}")
    print(f"  CRED:      {len(cred_list)}")
    print(f"  Anemia:    {len(anemia_list)}")
    print("============================================================")


if __name__ == "__main__":
    main()
