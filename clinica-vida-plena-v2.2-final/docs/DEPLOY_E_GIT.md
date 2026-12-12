# Guia de Versionamento Git, Deploy HTTPS e Manutenção (Cloudflare)

## 1. Versionamento Git

```bash
git init
git add .
git commit -m "chore: estrutura inicial Clínica Popular Vida Plena (Pages + Functions + D1)"
git branch -M main
git remote add origin https://github.com/sua-organizacao/clinica-vida-plena.git
git push -u origin main
```

> O arquivo `.gitignore` já está configurado para ignorar `.dev.vars`, `node_modules/` e `.wrangler/`.

---

## 2. Configuração de Variáveis Seguras

**Localmente** (crie o arquivo `.dev.vars` na raiz — nunca versione este arquivo):
```env
JWT_SECRET="gere-uma-chave-aleatoria-forte-com-openssl-rand-hex-32"
```

**Em Produção (Cloudflare Pages)**:
```bash
npx wrangler pages secret put JWT_SECRET
```

---

## 3. Criação e Migração do Banco D1

1. Crie o banco de dados na Cloudflare:
```bash
npx wrangler d1 create clinica-vida-plena-db
```
2. Copie o `database_id` retornado e atualize o campo `database_id` no arquivo `wrangler.toml`.
3. Aplique o schema e os dados iniciais remotamente:
```bash
npx wrangler d1 migrations apply clinica-vida-plena-db --remote
```

Para testar localmente antes do deploy:
```bash
npx wrangler d1 migrations apply clinica-vida-plena-db --local
npm run dev
```

---

## 4. Implantação com HTTPS Automático

Via CLI do Wrangler (TLS/HTTPS provisionado automaticamente pela Cloudflare):
```bash
npx wrangler pages deploy public
```

Ou conecte o repositório GitHub/GitLab diretamente no painel **Cloudflare Pages** (Build output directory: `public`, Root directory: `/`).

---

## 5. Rotina de Backup e Restauração

**Exportar backup completo (estrutura + dados):**
```bash
npx wrangler d1 export clinica-vida-plena-db --remote --output=backup-$(date +%F).sql
```

**Restaurar backup:**
```bash
npx wrangler d1 execute clinica-vida-plena-db --remote --file=backup-YYYY-MM-DD.sql
```

---

## 6. Monitoramento e Manutenção

**Acompanhar logs em tempo real (Pages Functions):**
```bash
npx wrangler pages deployment tail
```

**Aplicar futuras migrações de schema sem perda de dados:**
1. Crie um novo arquivo incremental em `/migrations/0003_descricao.sql` (ex: `ALTER TABLE ...`).
2. Execute:
```bash
npx wrangler d1 migrations apply clinica-vida-plena-db --remote
```
