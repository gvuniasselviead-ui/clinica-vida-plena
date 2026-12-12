import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSalt,
  hashPassword,
  verifyPassword,
  signJWT,
  verifyJWT,
} from '../functions/api/security.js';
import { onRequest } from '../functions/api/[[route]].js';

function createMockD1() {
  const state = {
    unidades: [
      { id: 1, nome: 'Unidade Centro', endereco: 'Av. Paulista, 1200', telefone: '(11) 3100-1001', status_conexao: 'Estável', ativa: 1 },
    ],
    usuarios: [],
    pacientes: [
      { id: 1, nome: 'João Pedro Oliveira', cpf: '12345678901', telefone: '(11) 98765-4321', data_nascimento: '1985-04-12' },
    ],
    agendamentos: [
      { id: 1, id_paciente: 1, id_profissional: 1, id_unidade: 1, data_hora_inicio: '2026-12-12T09:00:00', data_hora_fim: '2026-12-12T09:30:00', status: 'Confirmado' },
    ],
    auditoria: [],
  };

  return {
    state,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          if (sql.includes('FROM usuarios WHERE lower(email)')) {
            return state.usuarios.find((u) => u.email.toLowerCase() === bound[0]) || null;
          }
          if (sql.includes('FROM pacientes WHERE cpf = ?')) {
            return state.pacientes.find((p) => p.cpf === bound[0]) || null;
          }
          if (sql.includes('FROM agendamentos') && sql.includes("status != 'Cancelado'")) {
            return (
              state.agendamentos.find(
                (a) =>
                  a.id_profissional === bound[0] &&
                  a.data_hora_inicio === bound[1] &&
                  a.status !== 'Cancelado'
              ) || null
            );
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM unidades')) return { results: state.unidades };
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO auditoria')) {
            state.auditoria.push({ id: state.auditoria.length + 1, entidade: bound[1], acao: bound[3] });
            return { meta: { last_row_id: state.auditoria.length } };
          }
          return { meta: { last_row_id: 99 } };
        },
      };
      return stmt;
    },
  };
}

test('PBKDF2: geração e verificação de hash de senha', async () => {
  const salt = generateSalt();
  const hash = await hashPassword('Senha@123', salt);
  assert.equal(await verifyPassword('Senha@123', salt, hash), true);
  assert.equal(await verifyPassword('SenhaErrada', salt, hash), false);
});

test('JWT: assinatura e verificação com Web Crypto API', async () => {
  const secret = 'test-secret-key';
  const token = await signJWT({ sub: 1, perfil: 'Administrador' }, secret, 60);
  const payload = await verifyJWT(token, secret);
  assert.equal(payload.sub, 1);
  assert.equal(payload.perfil, 'Administrador');
  assert.equal(await verifyJWT(token, 'wrong-secret'), null);
});

test('Integração API: login, RBAC (403), CPF duplicado (409) e conflito de horário (409)', async () => {
  const db = createMockD1();
  const salt = generateSalt();
  const hash = await hashPassword('Senha@123', salt);
  db.state.usuarios.push({
    id: 2,
    nome: 'Mariana Costa',
    email: 'atendente@vidaplena.org.br',
    senha_hash: hash,
    salt,
    perfil: 'Atendente',
    id_unidade: 1,
    ativo: 1,
  });

  const env = { DB: db, JWT_SECRET: 'test-jwt-secret' };

  // 1. Login com falha (401)
  const badLogin = await onRequest({
    request: new Request('https://clinica.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'atendente@vidaplena.org.br', senha: 'errada' }),
    }),
    env,
  });
  assert.equal(badLogin.status, 401);

  // 2. Login com sucesso (200)
  const okLogin = await onRequest({
    request: new Request('https://clinica.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'atendente@vidaplena.org.br', senha: 'Senha@123' }),
    }),
    env,
  });
  assert.equal(okLogin.status, 200);
  const { token } = await okLogin.json();
  assert.ok(token);

  // 3. Atendente tentando criar Unidade -> 403 Forbidden
  const forbiddenRes = await onRequest({
    request: new Request('https://clinica.test/api/unidades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ nome: 'Unidade Oeste', endereco: 'Rua X', telefone: '1199999999' }),
    }),
    env,
  });
  assert.equal(forbiddenRes.status, 403);

  // 4. Cadastro duplicado de CPF -> 409 Conflict
  const dupCpfRes = await onRequest({
    request: new Request('https://clinica.test/api/pacientes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        nome: 'Outro Nome',
        cpf: '123.456.789-01',
        telefone: '(11) 99999-0000',
        data_nascimento: '1990-01-01',
      }),
    }),
    env,
  });
  assert.equal(dupCpfRes.status, 409);

  // 5. Agendamento conflitante -> 409 Conflict
  const conflictRes = await onRequest({
    request: new Request('https://clinica.test/api/agendamentos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        id_paciente: 1,
        id_profissional: 1,
        id_unidade: 1,
        data_hora_inicio: '2026-12-12T09:00:00',
        data_hora_fim: '2026-12-12T09:30:00',
      }),
    }),
    env,
  });
  assert.equal(conflictRes.status, 409);
});
