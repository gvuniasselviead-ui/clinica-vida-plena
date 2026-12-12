# Clínica Popular Vida Plena — Documentação Técnica

## 1. Visão Geral da Arquitetura (100% Cloudflare)

A aplicação opera em arquitetura de **3 camadas na Edge da Cloudflare**:

1. **Apresentação (Cloudflare Pages — `/public`)**:
   - HTML5, CSS3 e JavaScript Vanilla (ES6+).
   - **Detecção Automática de Dispositivo**: `/public/index.html` detecta `navigator.userAgent` e `window.matchMedia("(max-width: 768px)")`, direcionando automaticamente para `/mobile.html` (layout *Aplicação Funcional Mobile v2*) ou `/desktop.html` (layout *Aplicação Funcional v2*).
   - **Lógica Unificada (`/public/app.js`)**: Compartilhada entre Mobile e Desktop, mantendo sessão, unidade selecionada, acessibilidade (WCAG) e **fila de sincronização offline (`localStorage`)** para unidades com conexão instável (Norte e Leste).
2. **API de Proteção e Regras de Negócio (Cloudflare Pages Functions — `/functions/api/[[route]].js`)**:
   - Camada intermediária obrigatória (o front-end nunca acessa o banco diretamente).
   - Autenticação JWT (HS256) e hash PBKDF2-SHA256 via **Web Crypto API** nativa.
   - Controle de acesso baseado em perfis (RBAC) e registro automático de auditoria.
3. **Persistência SQL (Cloudflare D1 — `/migrations`)**:
   - SQLite distribuído na edge, com integridade referencial (`PRAGMA foreign_keys = ON`) e índice parcial único para impedir choque de horário por profissional.

---

## 2. Modelo Relacional e Dicionário de Dados

```text
unidades (1) ──────< (N) usuarios (1) ──────< (N) auditoria
   │                        │
   │                        └── (1) profissionais (1) ──┐
   │                                                    │
   └────────────────────────< (N) agendamentos >────────┘
                                        ▲
                                        │
                                  pacientes (1)
```

- **`unidades`**: `id`, `nome` (UNIQUE), `endereco`, `telefone`, `status_conexao` (`Estável` | `Instável` | `Offline`), `ativa`.
- **`usuarios`**: `id`, `nome`, `email` (UNIQUE), `senha_hash`, `salt`, `perfil` (`Administrador` | `Atendente` | `Profissional`), `id_unidade` (FK), `ativo`, `criado_em`.
- **`profissionais`**: `id`, `id_usuario` (FK), `nome`, `registro_conselho` (UNIQUE), `especialidade`, `id_unidade_padrao` (FK), `ativo`.
- **`pacientes`**: `id`, `nome`, `cpf` (UNIQUE), `telefone`, `email`, `data_nascimento`, `observacoes`, `criado_em`.
- **`agendamentos`**: `id`, `id_paciente` (FK), `id_profissional` (FK), `id_unidade` (FK), `data_hora_inicio`, `data_hora_fim`, `status`, `observacoes`, `criado_por` (FK), `atualizado_em`.
  - *Índice crítico*: `idx_agendamentos_conflito` em `(id_profissional, data_hora_inicio) WHERE status != 'Cancelado'`.
- **`auditoria`**: `id`, `id_usuario` (FK), `entidade`, `id_registro`, `acao`, `dados_antes` (JSON), `dados_depois` (JSON), `ip_origem`, `data_hora`.

---

## 3. Endpoints da API REST

| Método | Rota | Perfis Permitidos | Códigos HTTP |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Público | `200`, `400`, `401` |
| `POST` | `/api/auth/logout` | Público | `200` |
| `GET` | `/api/auth/me` | Autenticado | `200`, `401` |
| `GET` | `/api/unidades` | Todos os perfis | `200`, `401` |
| `POST` | `/api/unidades` | `Administrador` | `201`, `400`, `401`, `403` |
| `GET` | `/api/profissionais` | Todos os perfis | `200`, `401` |
| `POST` | `/api/profissionais` | `Administrador` | `201`, `400`, `401`, `403` |
| `GET` | `/api/pacientes` | Todos os perfis | `200`, `401` |
| `POST` | `/api/pacientes` | `Administrador`, `Atendente` | `201`, `400`, `401`, `403`, `409` |
| `GET` | `/api/agendamentos` | Todos os perfis | `200`, `401` |
| `POST` | `/api/agendamentos` | `Administrador`, `Atendente` | `201`, `400`, `401`, `403`, `409` |
| `PATCH` | `/api/agendamentos/:id` | Todos os perfis | `200`, `400`, `401`, `404`, `409` |
| `GET` | `/api/auditoria` | `Administrador`, `Atendente` | `200`, `401`, `403` |
| `GET` | `/api/dashboard/indicadores` | Todos os perfis | `200`, `401` |

---

## 4. Matriz de Permissões (RBAC)

| Funcionalidade | Administrador | Atendente | Profissional |
| :--- | :---: | :---: | :---: |
| Visualizar Unidades, Profissionais, Pacientes e Agenda | ✅ | ✅ | ✅ |
| Criar Unidades e Profissionais | ✅ | ❌ | ❌ |
| Cadastrar Pacientes | ✅ | ✅ | ❌ |
| Criar Agendamentos | ✅ | ✅ | ❌ |
| Atualizar Status / Reagendar Agendamentos | ✅ | ✅ | ✅ |
| Consultar Logs de Auditoria | ✅ | ✅ | ❌ |
| Visualizar Indicadores do Dashboard | ✅ | ✅ | ✅ |
