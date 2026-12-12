import {
  extractToken,
  jsonResponse,
  buildSecurityHeaders,
  signJWT,
  verifyJWT,
  verifyPassword,
} from './security.js';

const VALID_STATUSES = [
  'Agendado',
  'Confirmado',
  'Em atendimento',
  'Concluído',
  'Cancelado',
  'Falta',
  'Bloqueado',
];

function getJwtSecret(env) {
  return env.JWT_SECRET || 'dev-secret-change-in-production-via-wrangler-secret';
}

function getClientIp(request) {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '127.0.0.1';
}

async function registrarAuditoria(db, { id_usuario, entidade, id_registro, acao, dados_antes, dados_depois, ip_origem }) {
  await db
    .prepare(
      `INSERT INTO auditoria (id_usuario, entidade, id_registro, acao, dados_antes, dados_depois, ip_origem)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id_usuario ?? null,
      entidade,
      id_registro ?? null,
      acao,
      dados_antes ? JSON.stringify(dados_antes) : null,
      dados_depois ? JSON.stringify(dados_depois) : null,
      ip_origem || '127.0.0.1'
    )
    .run();
}

async function authenticate(request, env) {
  const token = extractToken(request);
  if (!token) return null;
  const payload = await verifyJWT(token, getJwtSecret(env));
  if (!payload || !payload.sub || !payload.perfil) return null;
  return payload;
}

function requireRole(user, allowedRoles, request) {
  if (!user) {
    return jsonResponse(request, { error: 'Não autenticado. Faça login para continuar.' }, 401);
  }
  if (allowedRoles && !allowedRoles.includes(user.perfil)) {
    return jsonResponse(
      request,
      { error: `Acesso negado. Perfil '${user.perfil}' não possui permissão para esta operação.` },
      403
    );
  }
  return null;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildSecurityHeaders(request) });
  }

  const db = env.DB;
  if (!db) {
    return jsonResponse(request, { error: 'Banco de dados D1 (binding DB) não configurado.' }, 500);
  }

  try {
    // 1. Autenticação
    if (path === '/api/auth/login' && method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || !body.email || !body.senha) {
        return jsonResponse(request, { error: 'E-mail e senha são obrigatórios.' }, 400);
      }

      const email = String(body.email).trim().toLowerCase();
      const usuario = await db
        .prepare(
          `SELECT id, nome, email, senha_hash, salt, perfil, id_unidade, ativo
           FROM usuarios WHERE lower(email) = ?`
        )
        .bind(email)
        .first();

      if (!usuario || !usuario.ativo) {
        return jsonResponse(request, { error: 'Credenciais inválidas ou usuário inativo.' }, 401);
      }

      const senhaValida = await verifyPassword(String(body.senha), usuario.salt, usuario.senha_hash);
      if (!senhaValida) {
        return jsonResponse(request, { error: 'Credenciais inválidas.' }, 401);
      }

      const token = await signJWT(
        {
          sub: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
          perfil: usuario.perfil,
          id_unidade: usuario.id_unidade,
        },
        getJwtSecret(env)
      );

      const userSafe = {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        perfil: usuario.perfil,
        id_unidade: usuario.id_unidade,
      };

      const cookieFlags = 'HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800';
      return jsonResponse(
        request,
        { token, usuario: userSafe },
        200,
        { 'Set-Cookie': `vp_token=${encodeURIComponent(token)}; ${cookieFlags}` }
      );
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      return jsonResponse(
        request,
        { ok: true },
        200,
        { 'Set-Cookie': 'vp_token=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0' }
      );
    }

    // Middleware de autenticação para todas as rotas abaixo
    const user = await authenticate(request, env);

    if (path === '/api/auth/me' && method === 'GET') {
      const authErr = requireRole(user, null, request);
      if (authErr) return authErr;
      return jsonResponse(request, { usuario: user });
    }

    // 2. Unidades
    if (path === '/api/unidades' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;
      const { results } = await db.prepare('SELECT * FROM unidades ORDER BY id ASC').all();
      return jsonResponse(request, { unidades: results });
    }

    if (path === '/api/unidades' && method === 'POST') {
      const authErr = requireRole(user, ['Administrador'], request);
      if (authErr) return authErr;

      const body = await request.json().catch(() => null);
      if (!body || !body.nome || !body.endereco || !body.telefone) {
        return jsonResponse(request, { error: 'Nome, endereço e telefone são obrigatórios.' }, 400);
      }

      const statusConexao = body.status_conexao || 'Estável';
      const result = await db
        .prepare(
          `INSERT INTO unidades (nome, endereco, telefone, status_conexao, ativa)
           VALUES (?, ?, ?, ?, 1)`
        )
        .bind(body.nome.trim(), body.endereco.trim(), body.telefone.trim(), statusConexao)
        .run();

      await registrarAuditoria(db, {
        id_usuario: user.sub,
        entidade: 'unidades',
        id_registro: result.meta?.last_row_id,
        acao: 'CRIAR',
        dados_antes: null,
        dados_depois: { nome: body.nome, status_conexao: statusConexao },
        ip_origem: getClientIp(request),
      });

      return jsonResponse(request, { id: result.meta?.last_row_id, message: 'Unidade criada com sucesso.' }, 201);
    }

    // 3. Profissionais
    if (path === '/api/profissionais' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;
      const { results } = await db
        .prepare(
          `SELECT p.*, u.nome AS unidade_nome
           FROM profissionais p
           LEFT JOIN unidades u ON u.id = p.id_unidade_padrao
           ORDER BY p.nome ASC`
        )
        .all();
      return jsonResponse(request, { profissionais: results });
    }

    if (path === '/api/profissionais' && method === 'POST') {
      const authErr = requireRole(user, ['Administrador'], request);
      if (authErr) return authErr;

      const body = await request.json().catch(() => null);
      if (!body || !body.nome || !body.registro_conselho || !body.especialidade) {
        return jsonResponse(request, { error: 'Nome, registro no conselho e especialidade são obrigatórios.' }, 400);
      }

      const result = await db
        .prepare(
          `INSERT INTO profissionais (id_usuario, nome, registro_conselho, especialidade, id_unidade_padrao, ativo)
           VALUES (?, ?, ?, ?, ?, 1)`
        )
        .bind(
          body.id_usuario ?? null,
          body.nome.trim(),
          body.registro_conselho.trim(),
          body.especialidade.trim(),
          body.id_unidade_padrao ?? null
        )
        .run();

      await registrarAuditoria(db, {
        id_usuario: user.sub,
        entidade: 'profissionais',
        id_registro: result.meta?.last_row_id,
        acao: 'CRIAR',
        dados_antes: null,
        dados_depois: body,
        ip_origem: getClientIp(request),
      });

      return jsonResponse(request, { id: result.meta?.last_row_id, message: 'Profissional cadastrado com sucesso.' }, 201);
    }

    // 4. Pacientes
    if (path === '/api/pacientes' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;

      const busca = (url.searchParams.get('q') || '').trim();
      let stmt;
      if (busca) {
        const cpfLimpo = busca.replace(/\D/g, '');
        stmt = db
          .prepare(
            `SELECT * FROM pacientes
             WHERE nome LIKE ? OR cpf LIKE ?
             ORDER BY nome ASC LIMIT 100`
          )
          .bind(`%${busca}%`, `%${cpfLimpo || busca}%`);
      } else {
        stmt = db.prepare('SELECT * FROM pacientes ORDER BY nome ASC LIMIT 100');
      }
      const { results } = await stmt.all();
      return jsonResponse(request, { pacientes: results });
    }

    if (path === '/api/pacientes' && method === 'POST') {
      const authErr = requireRole(user, ['Administrador', 'Atendente'], request);
      if (authErr) return authErr;

      const body = await request.json().catch(() => null);
      if (!body || !body.nome || !body.cpf || !body.telefone || !body.data_nascimento) {
        return jsonResponse(
          request,
          { error: 'Nome, CPF, telefone e data de nascimento são obrigatórios.' },
          400
        );
      }

      const cpfLimpo = String(body.cpf).replace(/\D/g, '');
      if (cpfLimpo.length !== 11) {
        return jsonResponse(request, { error: 'CPF inválido. Informe os 11 dígitos.' }, 400);
      }

      const existente = await db
        .prepare('SELECT * FROM pacientes WHERE cpf = ?')
        .bind(cpfLimpo)
        .first();

      if (existente) {
        return jsonResponse(
          request,
          {
            error: 'Já existe um paciente cadastrado com este CPF.',
            paciente_existente: existente,
          },
          409
        );
      }

      const result = await db
        .prepare(
          `INSERT INTO pacientes (nome, cpf, telefone, email, data_nascimento, observacoes)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(
          body.nome.trim(),
          cpfLimpo,
          body.telefone.trim(),
          body.email ? body.email.trim() : null,
          body.data_nascimento.trim(),
          body.observacoes ? body.observacoes.trim() : null
        )
        .run();

      await registrarAuditoria(db, {
        id_usuario: user.sub,
        entidade: 'pacientes',
        id_registro: result.meta?.last_row_id,
        acao: 'CRIAR',
        dados_antes: null,
        dados_depois: { nome: body.nome, cpf: cpfLimpo },
        ip_origem: getClientIp(request),
      });

      return jsonResponse(request, { id: result.meta?.last_row_id, message: 'Paciente cadastrado com sucesso.' }, 201);
    }

    // 5. Agendamentos
    if (path === '/api/agendamentos' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;

      const conditions = [];
      const params = [];

      const idUnidade = url.searchParams.get('id_unidade');
      const idProfissional = url.searchParams.get('id_profissional');
      const data = url.searchParams.get('data');
      const status = url.searchParams.get('status');

      if (idUnidade) {
        conditions.push('a.id_unidade = ?');
        params.push(Number(idUnidade));
      }
      if (idProfissional) {
        conditions.push('a.id_profissional = ?');
        params.push(Number(idProfissional));
      }
      if (data) {
        conditions.push('substr(a.data_hora_inicio, 1, 10) = ?');
        params.push(data);
      }
      if (status) {
        conditions.push('a.status = ?');
        params.push(status);
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const query = `
        SELECT a.*,
               p.nome AS paciente_nome, p.cpf AS paciente_cpf, p.telefone AS paciente_telefone,
               pr.nome AS profissional_nome, pr.especialidade AS profissional_especialidade,
               u.nome AS unidade_nome
        FROM agendamentos a
        JOIN pacientes p ON p.id = a.id_paciente
        JOIN profissionais pr ON pr.id = a.id_profissional
        JOIN unidades u ON u.id = a.id_unidade
        ${whereClause}
        ORDER BY a.data_hora_inicio ASC
      `;

      const { results } = await db.prepare(query).bind(...params).all();
      return jsonResponse(request, { agendamentos: results });
    }

    if (path === '/api/agendamentos' && method === 'POST') {
      const authErr = requireRole(user, ['Administrador', 'Atendente'], request);
      if (authErr) return authErr;

      const body = await request.json().catch(() => null);
      if (
        !body ||
        !body.id_paciente ||
        !body.id_profissional ||
        !body.id_unidade ||
        !body.data_hora_inicio ||
        !body.data_hora_fim
      ) {
        return jsonResponse(
          request,
          { error: 'Paciente, profissional, unidade e horários de início/fim são obrigatórios.' },
          400
        );
      }

      // Validação de conflito de horário para o mesmo profissional (não cancelado)
      const conflito = await db
        .prepare(
          `SELECT id, data_hora_inicio, status FROM agendamentos
           WHERE id_profissional = ? AND data_hora_inicio = ? AND status != 'Cancelado'`
        )
        .bind(Number(body.id_profissional), body.data_hora_inicio)
        .first();

      if (conflito) {
        return jsonResponse(
          request,
          {
            error: `Conflito de horário: o profissional já possui um agendamento (${conflito.status}) às ${body.data_hora_inicio}.`,
          },
          409
        );
      }

      const statusInicial = VALID_STATUSES.includes(body.status) ? body.status : 'Agendado';
      const result = await db
        .prepare(
          `INSERT INTO agendamentos (id_paciente, id_profissional, id_unidade, data_hora_inicio, data_hora_fim, status, observacoes, criado_por)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          Number(body.id_paciente),
          Number(body.id_profissional),
          Number(body.id_unidade),
          body.data_hora_inicio,
          body.data_hora_fim,
          statusInicial,
          body.observacoes ? body.observacoes.trim() : null,
          user.sub
        )
        .run();

      const novoId = result.meta?.last_row_id;
      await registrarAuditoria(db, {
        id_usuario: user.sub,
        entidade: 'agendamentos',
        id_registro: novoId,
        acao: 'CRIAR',
        dados_antes: null,
        dados_depois: { ...body, status: statusInicial },
        ip_origem: getClientIp(request),
      });

      return jsonResponse(request, { id: novoId, message: 'Agendamento criado com sucesso.' }, 201);
    }

    // PATCH /api/agendamentos/:id
    const agendamentoMatch = path.match(/^\/api\/agendamentos\/(\d+)$/);
    if (agendamentoMatch && method === 'PATCH') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;

      const id = Number(agendamentoMatch[1]);
      const atual = await db.prepare('SELECT * FROM agendamentos WHERE id = ?').bind(id).first();
      if (!atual) {
        return jsonResponse(request, { error: 'Agendamento não encontrado.' }, 404);
      }

      const body = await request.json().catch(() => null);
      if (!body) {
        return jsonResponse(request, { error: 'Payload inválido.' }, 400);
      }

      const novoStatus = body.status || atual.status;
      if (!VALID_STATUSES.includes(novoStatus)) {
        return jsonResponse(request, { error: `Status '${novoStatus}' inválido.` }, 400);
      }

      const novoInicio = body.data_hora_inicio || atual.data_hora_inicio;
      const novoFim = body.data_hora_fim || atual.data_hora_fim;
      const novasObs = body.observacoes !== undefined ? body.observacoes : atual.observacoes;

      // Se reagendou ou reativou, revalidar conflito de horário
      if (novoStatus !== 'Cancelado' && (novoInicio !== atual.data_hora_inicio || atual.status === 'Cancelado')) {
        const conflito = await db
          .prepare(
            `SELECT id, status FROM agendamentos
             WHERE id_profissional = ? AND data_hora_inicio = ? AND status != 'Cancelado' AND id != ?`
          )
          .bind(atual.id_profissional, novoInicio, id)
          .first();

        if (conflito) {
          return jsonResponse(
            request,
            { error: `Conflito de horário: já existe agendamento (${conflito.status}) para este profissional neste horário.` },
            409
          );
        }
      }

      await db
        .prepare(
          `UPDATE agendamentos
           SET status = ?, data_hora_inicio = ?, data_hora_fim = ?, observacoes = ?, atualizado_em = datetime('now')
           WHERE id = ?`
        )
        .bind(novoStatus, novoInicio, novoFim, novasObs, id)
        .run();

      const depois = { ...atual, status: novoStatus, data_hora_inicio: novoInicio, data_hora_fim: novoFim, observacoes: novasObs };
      await registrarAuditoria(db, {
        id_usuario: user.sub,
        entidade: 'agendamentos',
        id_registro: id,
        acao: 'ATUALIZAR',
        dados_antes: { status: atual.status, data_hora_inicio: atual.data_hora_inicio },
        dados_depois: { status: depois.status, data_hora_inicio: depois.data_hora_inicio },
        ip_origem: getClientIp(request),
      });

      return jsonResponse(request, { agendamento: depois, message: 'Agendamento atualizado com sucesso.' });
    }

    // 6. Auditoria
    if (path === '/api/auditoria' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente'], request);
      if (authErr) return authErr;

      const { results } = await db
        .prepare(
          `SELECT au.*, u.nome AS usuario_nome, u.perfil AS usuario_perfil
           FROM auditoria au
           LEFT JOIN usuarios u ON u.id = au.id_usuario
           ORDER BY au.data_hora DESC LIMIT 100`
        )
        .all();

      return jsonResponse(request, { auditoria: results });
    }

    // 7. Dashboard / Indicadores
    if (path === '/api/dashboard/indicadores' && method === 'GET') {
      const authErr = requireRole(user, ['Administrador', 'Atendente', 'Profissional'], request);
      if (authErr) return authErr;

      const porStatus = await db
        .prepare('SELECT status, COUNT(*) AS total FROM agendamentos GROUP BY status')
        .all();

      const porUnidade = await db
        .prepare(
          `SELECT u.id, u.nome, u.status_conexao, COUNT(a.id) AS total_agendamentos
           FROM unidades u
           LEFT JOIN agendamentos a ON a.id_unidade = u.id
           GROUP BY u.id
           ORDER BY u.id ASC`
        )
        .all();

      const totalRow = await db.prepare('SELECT COUNT(*) AS total FROM agendamentos').first();
      const faltasCancelamentosRow = await db
        .prepare("SELECT COUNT(*) AS total FROM agendamentos WHERE status IN ('Falta', 'Cancelado')")
        .first();

      const total = totalRow?.total || 0;
      const faltasCancelamentos = faltasCancelamentosRow?.total || 0;
      const taxaFaltasCancelamentos = total > 0 ? Number(((faltasCancelamentos / total) * 100).toFixed(1)) : 0;

      return jsonResponse(request, {
        total_agendamentos: total,
        taxa_faltas_cancelamentos: taxaFaltasCancelamentos,
        por_status: porStatus.results,
        por_unidade: porUnidade.results,
      });
    }

    return jsonResponse(request, { error: `Rota não encontrada: ${method} ${path}` }, 404);
  } catch (err) {
    return jsonResponse(request, { error: 'Erro interno no servidor.', detalhes: err.message }, 500);
  }
}
