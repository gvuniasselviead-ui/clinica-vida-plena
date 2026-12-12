-- Schema do Banco de Dados - Clínica Popular Vida Plena (Cloudflare D1 / SQLite)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS unidades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL UNIQUE,
  endereco TEXT NOT NULL,
  telefone TEXT NOT NULL,
  status_conexao TEXT NOT NULL DEFAULT 'Estável' CHECK(status_conexao IN ('Estável', 'Instável', 'Offline')),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK(ativa IN (0, 1))
);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK(perfil IN ('Administrador', 'Atendente', 'Profissional')),
  id_unidade INTEGER REFERENCES unidades(id) ON UPDATE CASCADE ON DELETE SET NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0, 1)),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profissionais (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_usuario INTEGER REFERENCES usuarios(id) ON UPDATE CASCADE ON DELETE SET NULL,
  nome TEXT NOT NULL,
  registro_conselho TEXT NOT NULL UNIQUE,
  especialidade TEXT NOT NULL,
  id_unidade_padrao INTEGER REFERENCES unidades(id) ON UPDATE CASCADE ON DELETE SET NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0, 1))
);

CREATE TABLE IF NOT EXISTS pacientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  cpf TEXT NOT NULL UNIQUE,
  telefone TEXT NOT NULL,
  email TEXT,
  data_nascimento TEXT NOT NULL,
  observacoes TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS agendamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_paciente INTEGER NOT NULL REFERENCES pacientes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  id_profissional INTEGER NOT NULL REFERENCES profissionais(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  id_unidade INTEGER NOT NULL REFERENCES unidades(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  data_hora_inicio TEXT NOT NULL,
  data_hora_fim TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Agendado' CHECK(status IN ('Agendado', 'Confirmado', 'Em atendimento', 'Concluído', 'Cancelado', 'Falta', 'Bloqueado')),
  observacoes TEXT,
  criado_por INTEGER REFERENCES usuarios(id) ON UPDATE CASCADE ON DELETE SET NULL,
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Regra crítica: impede dois agendamentos ativos (não cancelados) para o mesmo profissional no mesmo horário
CREATE UNIQUE INDEX IF NOT EXISTS idx_agendamentos_conflito
  ON agendamentos(id_profissional, data_hora_inicio)
  WHERE status != 'Cancelado';

CREATE INDEX IF NOT EXISTS idx_agendamentos_unidade_data
  ON agendamentos(id_unidade, data_hora_inicio);

CREATE INDEX IF NOT EXISTS idx_pacientes_nome
  ON pacientes(nome);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_usuario INTEGER REFERENCES usuarios(id) ON UPDATE CASCADE ON DELETE SET NULL,
  entidade TEXT NOT NULL,
  id_registro INTEGER,
  acao TEXT NOT NULL,
  dados_antes TEXT,
  dados_depois TEXT,
  ip_origem TEXT,
  data_hora TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auditoria_data
  ON auditoria(data_hora DESC);
