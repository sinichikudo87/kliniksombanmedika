import fs from 'fs';
import path from 'path';
import { BpjsBridgingConfig } from '@/types/queue';

export type BpjsServiceType = 'pcare' | 'antrol';

interface ServiceCredentialPair {
  consId: string;
  secretKey: string;
  userKey: string;
  userPcare?: string;
  passPcare?: string;
}

interface ServerBpjsCredentialsStore {
  environment: 'tester' | 'production';
  kdFaskes: string;
  namaFaskes: string;
  baseUrl: string;
  production: {
    pcare: ServiceCredentialPair;
    antrol: ServiceCredentialPair;
  };
  tester: {
    pcare: ServiceCredentialPair;
    antrol: ServiceCredentialPair;
  };
}

const CREDENTIALS_STORE_PATH = path.join(process.cwd(), 'data', 'bpjs-credentials.json');

function getEmptyStore(): ServerBpjsCredentialsStore {
  return {
    environment: 'production',
    kdFaskes: '019U901',
    namaFaskes: 'KLINIK SOMBAN MEDIKA',
    baseUrl: 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp',
    production: {
      pcare: { consId: '24048', secretKey: '', userKey: '', userPcare: '', passPcare: '' },
      antrol: { consId: '24048', secretKey: '', userKey: '' },
    },
    tester: {
      pcare: { consId: '11495', secretKey: '', userKey: '', userPcare: '', passPcare: '' },
      antrol: { consId: '11495', secretKey: '', userKey: '' },
    },
  };
}

export function readServerBpjsCredentialsStore(): ServerBpjsCredentialsStore {
  const fallback = getEmptyStore();
  try {
    if (!fs.existsSync(CREDENTIALS_STORE_PATH)) {
      return fallback;
    }
    const raw = fs.readFileSync(CREDENTIALS_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      environment: parsed?.environment === 'tester' ? 'tester' : 'production',
      kdFaskes: parsed?.kdFaskes || fallback.kdFaskes,
      namaFaskes: parsed?.namaFaskes || fallback.namaFaskes,
      baseUrl: parsed?.baseUrl || fallback.baseUrl,
      production: {
        pcare: { ...fallback.production.pcare, ...(parsed?.production?.pcare || {}) },
        antrol: { ...fallback.production.antrol, ...(parsed?.production?.antrol || {}) },
      },
      tester: {
        pcare: { ...fallback.tester.pcare, ...(parsed?.tester?.pcare || {}) },
        antrol: { ...fallback.tester.antrol, ...(parsed?.tester?.antrol || {}) },
      },
    };
  } catch {
    return fallback;
  }
}

export function writeServerBpjsCredentialsStore(updates: Partial<BpjsBridgingConfig>) {
  const store = readServerBpjsCredentialsStore();
  const nextEnv: 'tester' | 'production' =
    updates.environment === 'tester'
      ? 'tester'
      : updates.environment === 'production'
      ? 'production'
      : store.environment;

  const isUnmasked = (v?: string) => Boolean(v && v.trim() && !isMaskedPlaceholder(v));

  store.environment = nextEnv;
  if (updates.kdFaskes?.trim()) store.kdFaskes = updates.kdFaskes.trim();
  if (updates.namaFaskes?.trim()) store.namaFaskes = updates.namaFaskes.trim();
  if (updates.baseUrl?.trim()) store.baseUrl = updates.baseUrl.trim();

  const bucket = store[nextEnv];
  if (isUnmasked(updates.consIdPcare)) bucket.pcare.consId = updates.consIdPcare!.trim();
  else if (isUnmasked(updates.consId) && !isUnmasked(updates.consIdAntrol)) bucket.pcare.consId = updates.consId!.trim();

  if (isUnmasked(updates.secretKeyPcare)) bucket.pcare.secretKey = updates.secretKeyPcare!.trim();
  if (isUnmasked(updates.userKeyPcare)) bucket.pcare.userKey = updates.userKeyPcare!.trim();

  if (updates.userPcareDev !== undefined && !isMaskedPlaceholder(updates.userPcareDev)) {
    bucket.pcare.userPcare = updates.userPcareDev.trim();
  }
  if (isUnmasked(updates.passPcareDev)) {
    bucket.pcare.passPcare = updates.passPcareDev!.trim();
  }

  if (isUnmasked(updates.consIdAntrol) || isUnmasked(updates.consId)) {
    bucket.antrol.consId = (isUnmasked(updates.consIdAntrol) ? updates.consIdAntrol! : updates.consId!).trim();
  }
  if (isUnmasked(updates.secretKeyAntrol) || isUnmasked(updates.secretKey)) {
    bucket.antrol.secretKey = (isUnmasked(updates.secretKeyAntrol) ? updates.secretKeyAntrol! : updates.secretKey!).trim();
  }
  if (isUnmasked(updates.userKeyAntrol) || isUnmasked(updates.userKey)) {
    bucket.antrol.userKey = (isUnmasked(updates.userKeyAntrol) ? updates.userKeyAntrol! : updates.userKey!).trim();
  }

  try {
    fs.mkdirSync(path.dirname(CREDENTIALS_STORE_PATH), { recursive: true });
    fs.writeFileSync(CREDENTIALS_STORE_PATH, JSON.stringify(store, null, 2) + '\n', 'utf8');
  } catch {
    // Ignore read-only filesystem errors in ephemeral containers
  }
  return store;
}

export function maskSecretValue(value?: string | null): string {
  const clean = (value || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) {
    return `${clean.slice(0, 2)}••••`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function isMaskedPlaceholder(value?: string | null): boolean {
  return Boolean(value && value.includes('••••'));
}

function cleanOverride(value?: string | null): string {
  const v = (value || '').trim();
  if (!v || isMaskedPlaceholder(v)) return '';
  return v;
}

export function getEnvBpjsDefaults(targetEnv: 'tester' | 'production') {
  const store = readServerBpjsCredentialsStore();
  const bucket = store[targetEnv];
  return {
    consId: bucket.antrol.consId || bucket.pcare.consId || '',
    secretKey: bucket.antrol.secretKey || bucket.pcare.secretKey || '',
    consIdPcare: bucket.pcare.consId || '',
    secretKeyPcare: bucket.pcare.secretKey || '',
    userKeyPcare: bucket.pcare.userKey || '',
    consIdAntrol: bucket.antrol.consId || '',
    secretKeyAntrol: bucket.antrol.secretKey || '',
    userKeyAntrol: bucket.antrol.userKey || '',
    userPcare: bucket.pcare.userPcare || '',
    passPcare: bucket.pcare.passPcare || '',
  };
}

function pickExcludingOpposite(
  candidate: string | undefined,
  oppositeDefault: string
): string {
  const clean = cleanOverride(candidate);
  if (!clean) return '';
  if (oppositeDefault && clean === oppositeDefault) return '';
  return clean;
}

export function resolveBpjsServiceCredentials(params: {
  dbCfg?: any;
  overrides?: {
    consId?: string;
    secretKey?: string;
    userKey?: string;
    consIdPcare?: string;
    secretKeyPcare?: string;
    userKeyPcare?: string;
    consIdAntrol?: string;
    secretKeyAntrol?: string;
    userKeyAntrol?: string;
    userPcareDev?: string;
    passPcareDev?: string;
    kdFaskes?: string;
  };
  environment?: 'tester' | 'production' | string;
  service: BpjsServiceType;
}) {
  const { dbCfg, overrides, service } = params;
  const store = readServerBpjsCredentialsStore();
  const targetEnv: 'tester' | 'production' =
    params.environment === 'tester' || params.environment === 'development'
      ? 'tester'
      : params.environment === 'production'
      ? 'production'
      : dbCfg?.environment === 'tester'
      ? 'tester'
      : dbCfg?.environment === 'production'
      ? 'production'
      : store.environment;

  const envDefaults = getEnvBpjsDefaults(targetEnv);
  const oppositeDefaults = getEnvBpjsDefaults(targetEnv === 'production' ? 'tester' : 'production');

  let consId = '';
  let secretKey = '';
  let userKey = '';

  if (service === 'pcare') {
    consId =
      pickExcludingOpposite(overrides?.consIdPcare, oppositeDefaults.consIdPcare) ||
      pickExcludingOpposite(dbCfg?.cons_id_pcare || dbCfg?.consIdPcare, oppositeDefaults.consIdPcare) ||
      envDefaults.consIdPcare ||
      pickExcludingOpposite(overrides?.consId, oppositeDefaults.consId) ||
      pickExcludingOpposite(dbCfg?.cons_id || dbCfg?.consId, oppositeDefaults.consId) ||
      envDefaults.consId;

    secretKey =
      pickExcludingOpposite(overrides?.secretKeyPcare, oppositeDefaults.secretKeyPcare) ||
      pickExcludingOpposite(dbCfg?.secret_key_pcare || dbCfg?.secretKeyPcare, oppositeDefaults.secretKeyPcare) ||
      envDefaults.secretKeyPcare ||
      pickExcludingOpposite(overrides?.secretKey, oppositeDefaults.secretKey) ||
      pickExcludingOpposite(dbCfg?.secret_key || dbCfg?.secretKey, oppositeDefaults.secretKey) ||
      envDefaults.secretKey;

    userKey =
      pickExcludingOpposite(overrides?.userKeyPcare, oppositeDefaults.userKeyPcare) ||
      pickExcludingOpposite(dbCfg?.user_key_pcare || dbCfg?.userKeyPcare, oppositeDefaults.userKeyPcare) ||
      envDefaults.userKeyPcare;
  } else {
    consId =
      pickExcludingOpposite(overrides?.consIdAntrol, oppositeDefaults.consIdAntrol) ||
      pickExcludingOpposite(dbCfg?.cons_id_antrol || dbCfg?.consIdAntrol, oppositeDefaults.consIdAntrol) ||
      envDefaults.consIdAntrol ||
      pickExcludingOpposite(overrides?.consId, oppositeDefaults.consId) ||
      pickExcludingOpposite(dbCfg?.cons_id || dbCfg?.consId, oppositeDefaults.consId) ||
      envDefaults.consId;

    secretKey =
      pickExcludingOpposite(overrides?.secretKeyAntrol, oppositeDefaults.secretKeyAntrol) ||
      pickExcludingOpposite(dbCfg?.secret_key_antrol || dbCfg?.secretKeyAntrol, oppositeDefaults.secretKeyAntrol) ||
      envDefaults.secretKeyAntrol ||
      pickExcludingOpposite(overrides?.secretKey, oppositeDefaults.secretKey) ||
      pickExcludingOpposite(dbCfg?.secret_key || dbCfg?.secretKey, oppositeDefaults.secretKey) ||
      envDefaults.secretKey;

    userKey =
      pickExcludingOpposite(overrides?.userKeyAntrol, oppositeDefaults.userKeyAntrol) ||
      pickExcludingOpposite(overrides?.userKey, oppositeDefaults.userKeyAntrol) ||
      pickExcludingOpposite(dbCfg?.user_key_antrol || dbCfg?.userKeyAntrol || dbCfg?.user_key || dbCfg?.userKey, oppositeDefaults.userKeyAntrol) ||
      envDefaults.userKeyAntrol;
  }

  const userPcare =
    cleanOverride(overrides?.userPcareDev) ||
    cleanOverride(dbCfg?.dev_user || dbCfg?.userPcareDev) ||
    envDefaults.userPcare;

  const passPcare =
    cleanOverride(overrides?.passPcareDev) ||
    cleanOverride(dbCfg?.dev_pass || dbCfg?.passPcareDev) ||
    envDefaults.passPcare;

  const kdFaskes =
    cleanOverride(overrides?.kdFaskes) ||
    cleanOverride(dbCfg?.kd_faskes || dbCfg?.kdFaskes) ||
    store.kdFaskes ||
    '019U901';
  const namaFaskes =
    cleanOverride(dbCfg?.nama_faskes || dbCfg?.namaFaskes) ||
    store.namaFaskes ||
    'KLINIK SOMBAN MEDIKA';

  return {
    environment: targetEnv,
    service,
    consId,
    secretKey,
    userKey,
    userPcare,
    passPcare,
    kdFaskes,
    namaFaskes,
  };
}

export function sanitizeBpjsConfigForClient(dbCfg?: any): BpjsBridgingConfig {
  const store = readServerBpjsCredentialsStore();
  const effectiveEnv: 'tester' | 'production' =
    dbCfg?.environment === 'tester'
      ? 'tester'
      : dbCfg?.environment === 'production'
      ? 'production'
      : store.environment;

  const antrolCreds = resolveBpjsServiceCredentials({
    dbCfg,
    environment: effectiveEnv,
    service: 'antrol',
  });
  const pcareCreds = resolveBpjsServiceCredentials({
    dbCfg,
    environment: effectiveEnv,
    service: 'pcare',
  });

  const defaultBaseUrl =
    effectiveEnv === 'production'
      ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';

  const rawBaseUrl = (dbCfg?.baseUrl || dbCfg?.base_url || store.baseUrl || '').trim();
  const baseUrl =
    rawBaseUrl && !rawBaseUrl.includes('vclaim')
      ? rawBaseUrl
      : defaultBaseUrl;

  return {
    kdFaskes: dbCfg?.kdFaskes || dbCfg?.kd_faskes || store.kdFaskes || '019U901',
    namaFaskes: dbCfg?.namaFaskes || dbCfg?.nama_faskes || store.namaFaskes || 'KLINIK SOMBAN MEDIKA',
    jenisBridging: 'Antrean Online FKTP (Mobile JKN) & PCare',
    consId: antrolCreds.consId || pcareCreds.consId,
    secretKey: '',
    userKey: '',
    consIdPcare: pcareCreds.consId,
    secretKeyPcare: '',
    userKeyPcare: '',
    consIdAntrol: antrolCreds.consId,
    secretKeyAntrol: '',
    userKeyAntrol: '',
    secretKeyMasked: maskSecretValue(antrolCreds.secretKey || pcareCreds.secretKey),
    userKeyMasked: maskSecretValue(antrolCreds.userKey),
    secretKeyPcareMasked: maskSecretValue(pcareCreds.secretKey),
    userKeyPcareMasked: maskSecretValue(pcareCreds.userKey),
    secretKeyAntrolMasked: maskSecretValue(antrolCreds.secretKey),
    userKeyAntrolMasked: maskSecretValue(antrolCreds.userKey),
    passPcareMasked: maskSecretValue(pcareCreds.passPcare),
    hasSecretKey: Boolean(antrolCreds.secretKey || pcareCreds.secretKey),
    hasSecretKeyPcare: Boolean(pcareCreds.secretKey),
    hasUserKeyPcare: Boolean(pcareCreds.userKey),
    hasSecretKeyAntrol: Boolean(antrolCreds.secretKey),
    hasUserKeyAntrol: Boolean(antrolCreds.userKey),
    hasPassPcare: Boolean(pcareCreds.passPcare),
    userPcareDev: pcareCreds.userPcare || '',
    passPcareDev: '',
    emailFaskes: 'sombanmedika@gmail.com',
    environment: effectiveEnv,
    baseUrl,
    isOnline: Boolean(dbCfg?.isOnline ?? (dbCfg?.is_online === 1 || dbCfg?.is_online === true)),
    lastSyncTimestamp: new Date().toISOString(),
  };
}
