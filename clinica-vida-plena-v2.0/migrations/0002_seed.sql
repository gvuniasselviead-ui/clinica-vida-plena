-- Dados iniciais (Seed) - Clínica Popular Vida Plena
-- Senha padrão dos usuários de teste: Senha@123 (PBKDF2-SHA256, 100.000 iterações)

INSERT OR IGNORE INTO unidades (id, nome, endereco, telefone, status_conexao, ativa) VALUES
  (1, 'Unidade Centro', 'Av. Paulista, 1200 - Bela Vista, São Paulo/SP', '(11) 3100-1001', 'Estável', 1),
  (2, 'Unidade Norte', 'Av. Tucuruvi, 450 - Tucuruvi, São Paulo/SP', '(11) 3100-1002', 'Instável', 1),
  (3, 'Unidade Sul', 'Av. Santo Amaro, 2100 - Brooklin, São Paulo/SP', '(11) 3100-1003', 'Estável', 1),
  (4, 'Unidade Leste', 'Rua Melo Freire, 890 - Tatuapé, São Paulo/SP', '(11) 3100-1004', 'Instável', 1);

INSERT OR IGNORE INTO usuarios (id, nome, email, senha_hash, salt, perfil, id_unidade, ativo) VALUES
  (1, 'Carlos Eduardo Silva', 'admin@vidaplena.org.br', '1db480c78e37f7e1f0b122e2754455ef6b248a76051d685f2b0ca59067a74cf2', '5091e35b55808f5b53ce478a12e9f417', 'Administrador', 1, 1),
  (2, 'Mariana Costa', 'atendente@vidaplena.org.br', '7845a5ca45bd1f70b6e64ed4a84a99c4b28a25d3089e84923fe20b654475230d', 'ca8a7852311a63fa48b846dd6012bdc9', 'Atendente', 1, 1),
  (3, 'Dra. Ana Paula Mendes', 'ana.mendes@vidaplena.org.br', '0fc84935b51641dbe653c47d1fa399383bd28533fc318346befd55342be5c29e', '72482387dc8e385ba42600800c3be46e', 'Profissional', 1, 1);

INSERT OR IGNORE INTO profissionais (id, id_usuario, nome, registro_conselho, especialidade, id_unidade_padrao, ativo) VALUES
  (1, 3, 'Dra. Ana Paula Mendes', 'CRM-SP 145820', 'Clínica Geral', 1, 1),
  (2, NULL, 'Dr. Roberto Almeida', 'CRM-SP 189412', 'Cardiologia', 1, 1),
  (3, NULL, 'Dra. Juliana Ferreira', 'CRM-SP 201345', 'Pediatria', 2, 1),
  (4, NULL, 'Dr. Marcos Vinícius', 'CRP 06/98412', 'Psicologia', 3, 1);

INSERT OR IGNORE INTO pacientes (id, nome, cpf, telefone, email, data_nascimento, observacoes) VALUES
  (1, 'João Pedro Oliveira', '12345678901', '(11) 98765-4321', 'joao.oliveira@email.com', '1985-04-12', 'Hipertensão controlada'),
  (2, 'Maria das Graças Santos', '23456789012', '(11) 97654-3210', 'maria.santos@email.com', '1972-09-23', 'Alergia a dipirona'),
  (3, 'Lucas Henrique Souza', '34567890123', '(11) 96543-2109', 'lucas.souza@email.com', '1998-01-15', NULL),
  (4, 'Fernanda Lima Pereira', '45678901234', '(11) 95432-1098', 'fernanda.lima@email.com', '1990-11-30', 'Gestante - pré-natal');

INSERT OR IGNORE INTO agendamentos (id, id_paciente, id_profissional, id_unidade, data_hora_inicio, data_hora_fim, status, observacoes, criado_por) VALUES
  (1, 1, 1, 1, '2026-12-12T09:00:00', '2026-12-12T09:30:00', 'Confirmado', 'Retorno de rotina', 2),
  (2, 2, 2, 1, '2026-12-12T10:00:00', '2026-12-12T10:30:00', 'Agendado', 'Avaliação cardiológica', 2),
  (3, 3, 3, 2, '2026-12-12T11:00:00', '2026-12-12T11:30:00', 'Concluído', 'Consulta pediátrica', 2),
  (4, 4, 1, 1, '2026-12-12T14:00:00', '2026-12-12T14:30:00', 'Falta', 'Paciente não compareceu', 2);

INSERT OR IGNORE INTO auditoria (id, id_usuario, entidade, id_registro, acao, dados_antes, dados_depois, ip_origem) VALUES
  (1, 2, 'agendamentos', 1, 'CRIAR', NULL, '{"status":"Agendado","id_paciente":1}', '127.0.0.1'),
  (2, 2, 'agendamentos', 1, 'ATUALIZAR', '{"status":"Agendado"}', '{"status":"Confirmado"}', '127.0.0.1');
