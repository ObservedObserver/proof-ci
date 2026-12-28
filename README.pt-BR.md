# Proof CI

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | **Português (Brasil)**

![O Proof CI reduz a conta de CI em cerca de 90%. No exemplo de 1.000 atualizações de pull requests, o custo do GitHub cai de US$ 180 para US$ 10 e o da Vercel (piloto) de US$ 70 para US$ 14. O total cai de US$ 250 para US$ 24.](assets/hero.png)

**Evite pagar ao GitHub Actions para repetir testes que acabaram de passar na sua máquina de confiança.**

Com o Proof CI, desenvolvedores e agentes de programação podem assinar os resultados dos testes locais ao fazer um commit em uma máquina cadastrada. O GitHub Actions verifica a assinatura em segundos e pula as etapas de instalação, build e testes que já foram executadas. Nos nossos repositórios, isso reduz os gastos com CI hospedada em cerca de 90% e em mais de 99% nas matrizes de testes mais pesadas.

[Por que usar o Proof CI](#por-que-usar-o-proof-ci) | [Quanto você economiza](#quanto-você-economiza) | [Como funciona](#como-funciona) | [Modelo de confiança](#modelo-de-confiança) | [Início rápido](#adicionar-o-proof-ci-a-outro-projeto) | [Comandos](#comandos)

## Por que usar o Proof CI

Antes, era fácil esquecer a conta de integração contínua (CI) na nuvem. Quando as pessoas escrevem e enviam código no próprio ritmo, até as equipes mais ativas fazem uma quantidade moderada de commits e pull requests (PRs) por dia. O custo de rodar todos os testes no GitHub a cada atualização valia a pena.

Os agentes de programação mudaram essa conta. Quando eles escrevem correções, resolvem falhas e abrem e atualizam PRs, um único repositório pode acumular centenas de commits e atualizações de PRs em um dia. O custo da CI hospedada cresce no mesmo ritmo da produção dos agentes.

Desativar a CI também não é uma opção. Com tantas mudanças, as verificações automáticas são essenciais para manter o código estável. Os testes continuam necessários, mas você pode evitar o custo de repeti-los em runners na nuvem depois que já passaram na sua máquina.

O Proof CI transfere parte da verificação para máquinas em que você já confia e pelas quais já paga. Na branch base, faça commit de uma política de confiança com as chaves de assinatura, os comandos de teste e os ambientes autorizados. Quando um agente ou desenvolvedor faz um commit em uma máquina cadastrada, um hook do Git executa as verificações aprovadas e grava um recibo assinado na mensagem do commit. O GitHub Actions verifica a assinatura em segundos e evita repetir o trabalho. PRs de forks, chaves não autorizadas, recibos vencidos, mudanças na base e alterações em arquivos protegidos acionam a CI normal na nuvem.

Neste repositório, o PR da versão 0.3.0 [pulou os seis jobs de teste](https://github.com/ObservedObserver/proof-ci/actions/runs/51255915911) após uma verificação do recibo que levou 8 segundos.

## Quanto você economiza

### GitHub Actions

![Comparação dos minutos cobrados pelo GitHub. Com o Proof CI, as execuções de 10, 30 e 60 minutos passam a 1 minuto, com economias de 90%, 96,7% e 98,3%, respectivamente.](assets/savings.png)

O GitHub cobra cada job em minutos inteiros. Verificar um recibo leva poucos segundos, então a cobrança é de um minuto de Linux, tanto para uma suíte de dez minutos quanto para uma de duas horas.

Com agentes enviando atualizações o dia todo, você pode chegar a 1.000 execuções de CI em PRs em uma ou duas semanas, muito antes de completar um ano. Veja o custo de 1.000 atualizações de PRs em um repositório privado.

| CI a cada atualização | Sem Proof CI | Com recibo válido | Economia |
| --- | ---: | ---: | ---: |
| 10 min no Linux | $60 | $6 | 90% |
| 30 min no Linux | $180 | $6 | 96.7% |
| 60 min no Linux | $360 | $6 | 98.3% |
| 60 min em cada sistema (Linux, Windows e macOS) | $4,680 | $6 | 99.87% |

Os valores usam os [preços de tabela do GitHub](https://docs.github.com/en/billing/reference/actions-runner-pricing) de dezembro de 2026, sem descontar os minutos incluídos no plano. O minuto custa US$ 0,006 no Linux, US$ 0,010 no Windows e US$ 0,062 no macOS. A última linha pressupõe que uma execução local aprovada em uma máquina de confiança cubra as três plataformas. Isso funciona para equipes cujos agentes já validam cada plataforma em ambientes locais isolados. Se você depende da CI para testar as outras plataformas, mantenha esses jobs no GitHub e economize na que testa localmente. Você decide isso para cada verificação.

A economia real depende de quantas execuções têm um recibo válido. As execuções sem recibo válido e as verificações que você mantiver no GitHub custam o mesmo de antes. Em repositórios públicos com runners padrão gratuitos, você economiza tempo de fila e de execução.

### Vercel (projeto piloto)

A Vercel também cobra os builds em minutos inteiros, [a partir de US$ 0,014 por minuto](https://vercel.com/docs/pricing) em uma máquina padrão. O [piloto de prévias](docs/vercel.md) gera o build de PRs em rascunho na sua máquina e envia o resultado. A Vercel só precisa processar o upload. Estimamos um minuto de cobrança, o que reduz o custo de um build de cinco minutos de US$ 0,070 para US$ 0,014, uma economia de 80%. O piloto também roda dois jobs curtos no GitHub por push, por cerca de US$ 0,004 no total. Quando o PR fica pronto para revisão, a Vercel volta a gerar o build a partir do código-fonte.

A conta no topo da página soma os dois serviços para 1.000 atualizações, cada uma com 30 minutos de CI no Linux e cinco minutos de build da prévia do rascunho. O custo do GitHub cai de US$ 180 para US$ 10, sendo US$ 6 para verificar recibos e US$ 4 para os jobs de prévia. O da Vercel cai de US$ 70 para US$ 14.

## Como funciona

![Ao fazer o commit, os testes rodam localmente e o resultado positivo é assinado. Após o push, o GitHub verifica a assinatura. Se for válida, a CI completa é dispensada e a cobrança é de 1 minuto. Caso contrário, toda a CI é executada normalmente.](assets/how-it-works.png)

Como o recibo acompanha a mensagem do commit, você não precisa hospedar nenhum serviço nem enviar o recibo a um sistema externo. No GitHub Actions, o verificador examina diretamente o evento do GitHub e os objetos Git locais sem executar código do PR.

O recibo ocupa uma linha da mensagem do commit. Este exemplo é da versão 0.3.0, com a assinatura abreviada.

```text
Proof-CI: v2.unit.0.0.1798003467.DstEDKUH5F...UZLLBA
```

A assinatura abrange o repositório, a verificação, o commit base, a árvore de arquivos, a política, a chave, o ambiente, o horário e o resultado. Qualquer divergência aciona a CI completa. Consulte as regras exatas no [protocolo de recibos](docs/protocol.md).

### Quais commits podem pular a CI

![Antes de iniciar a CI, o Proof CI verifica em cada commit se o signatário é de confiança, se a versão da CI está atualizada e se o código é o mesmo. Se todas as condições forem atendidas, a CI é dispensada e a cobrança é de 1 minuto. Caso contrário, a CI completa é executada.](assets/routing.png)

O Proof CI examina cada commit do PR antes da CI habitual. Basta uma verificação falhar para que toda a CI seja executada. A confiança é atribuída a cada signatário, o que permite que desenvolvedores com e sem autorização trabalhem no mesmo repositório.

**Cada recibo está vinculado a uma versão da CI.** Confiar no signatário por si só não basta. O recibo registra o commit base exato e a política usada nos testes. Se o workflow, o comando de teste ou qualquer outro conteúdo da branch base tiver mudado desde então, o recibo deixa de corresponder e a versão mais recente da CI é executada por completo. Um resultado obtido com uma configuração antiga não serve para passar nas verificações atuais.

## Recursos

![No GitHub Actions, um recibo válido dispensa a instalação, o build e os testes, reduzindo 30 minutos para 1. No piloto da Vercel, o build local das prévias de rascunhos reduz 5 minutos para 1. Há assinatura automática, CI de contingência e resultados em JSON para agentes, sem serviços para hospedar.](assets/features.png)

O Proof CI só precisa do Node.js 22 ou superior e do Git. Não há dependências em tempo de execução. A CLI dispensa o token da API do GitHub e a CI nunca armazena segredos de assinatura.

## Modelo de confiança

O Proof CI se baseia na delegação explícita de confiança e não oferece atestação remota. A assinatura comprova que o titular de uma chave aprovada atestou o sucesso de uma verificação para uma árvore de arquivos, uma base e uma política específicas. Ela não consegue provar de forma independente o que foi executado em uma máquina controlada pelo signatário.

Cadastre apenas pessoas e máquinas em que você confia para atestar esses resultados. Mantenha no GitHub as verificações específicas de plataforma, as de lançamento de versões e as que envolvem questões sensíveis de segurança. PRs de forks sempre executam toda a CI na nuvem. Leia o [guia de segurança](SECURITY.md) antes de permitir que verificações sejam puladas.

## Adicionar o Proof CI a outro projeto

Primeiro, instale um pacote da CLI que você já revisou. No repositório do Proof CI, faça checkout da tag `v0.3.0`, execute `npm pack` e instale o pacote globalmente com `npm install --global ./proof-ci-0.3.0.tgz`. Depois, em um projeto Node com origin no GitHub e um arquivo de lock do npm, execute o comando abaixo.

```sh
proof-ci init --tree --workflow
```

Revise a política e o [workflow](docs/github-actions.md) gerados e confira se os comandos locais e de contingência correspondem à sua suíte de testes. Faça o merge do PR de configuração pela CI normal. Depois, execute `git fetch origin main` e `proof-ci install` em cada clone de confiança. Se já houver um workflow de testes, omita `--workflow` e integre o verificador ao job existente.

Consulte o [guia de hooks do Git](docs/hooks.md) para ativar a assinatura de árvores de arquivos por verificação e cadastrar as chaves dos desenvolvedores. Após a instalação, você e seus agentes podem fazer commits, enviar alterações e abrir PRs como de costume. O resultado assinado acompanha um campo curto no fim da mensagem do commit (trailer do Git). Para verificações que dependam da identidade exata do commit, use o modo a seguir.

## Modo de commit exato

Em um projeto sob seu controle, inicialize a política com o nome exato do repositório no GitHub.

```sh
proof-ci init example/widget
```

O comando cria uma chave privada local se necessário e grava em `.proof-ci.json` a chave pública, uma verificação `unit`, o sistema operacional atual, a arquitetura da CPU e a versão exata do Node. Revise o comando gerado (por padrão, `node --test`), confirme que ele falha quando nenhum teste é encontrado e mantenha os comandos locais e de CI alinhados.

Faça commit da política e [instale o workflow](docs/github-actions.md) na branch de destino pela CI normal. Em seguida, em uma branch cujo histórico inclua o commit base mais recente, faça commit das alterações, prepare as dependências e execute os comandos abaixo.

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` envia os logs dos testes para stderr em tempo real e escreve um único comentário HTML em stdout. Cole esse comentário em uma linha separada na descrição do PR. Ele contém um recibo público assinado e vinculado àquele commit. Cada novo commit exige um novo recibo. Se o recibo estiver ausente, vencido ou inválido, a CI normal continua ativa.

Para testar apenas localmente, indique uma branch base local com commits, como `--base main`. A CLI nunca envia branches nem edita PRs.

## Comandos

| Comando | Comportamento |
| --- | --- |
| `proof-ci init [OWNER/REPO] [--tree] [--workflow]` | Identifica o repositório do GitHub a partir de origin. Como opção, ativa os trailers e gera um workflow. |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | Configura verificações automáticas. Os valores padrão são `unit` e `origin/main`. |
| `proof-ci uninstall` | Remove o hook gerenciado pelo Proof CI e a configuração local. |
| `proof-ci prepare` | Executa ou reutiliza as verificações das alterações preparadas para o commit e retorna JSON para os [agentes](docs/agents.md). |
| `proof-ci status` | Valida os trailers do HEAD atual em relação à base local configurada e retorna JSON. |
| `proof-ci keygen` | Cria uma chave de assinatura se ainda não houver uma e escreve apenas a chave pública em stdout. |
| `proof-ci run CHECK --base REF` | Executa uma verificação aprovada na raiz do repositório Git. Em caso de sucesso, assina o resultado e exibe o marcador. |
| `proof-ci verify CHECK --base REF` | Valida o recibo do cache local em relação ao checkout atual. Um código de saída diferente de zero indica que não é possível reutilizá-lo. |
| `proof-ci marker CHECK --base REF` | Verifica o recibo em cache e o exibe como marcador de comentário para o PR. |
| `proof-ci body CHECK --base REF` | Lê a descrição do PR de stdin, substitui o marcador da verificação e escreve a descrição atualizada em stdout. |

A chave de assinatura padrão fica em `~/.proof-ci/signing.pem`. Para usar uma chave dedicada, defina `PROOF_CI_KEY` com o caminho de um arquivo privado **fora do diretório de checkout**. Os recibos ficam em cache em `proof-ci/` dentro do diretório Git, mantendo os arquivos gerados fora da árvore de trabalho.

## Prévias opcionais da Vercel

Você também pode [configurar prévias de rascunhos](docs/vercel.md) para um site estático ou projeto Next.js de confiança. Um hook pre-push separado gera no Docker o build de uma cópia do conteúdo do commit. Um workflow da branch principal publica o link da prévia e o status do commit. Se não houver uma prévia correspondente ou se o PR for marcado como pronto para revisão, a Vercel assume o build. O piloto requer acesso ao GitHub e à Vercel na máquina de desenvolvimento e funciona de forma independente do workflow de recibos de testes.

## Desenvolvimento do Proof CI

Em um clone de confiança deste repositório, com Node 22 ou superior e Git, execute o comando abaixo.

```sh
npm run setup
```

Os testes e o hook funcionam sem instalação global nem dependências. Para executar o comando opcional `npm run typecheck`, rode `npm ci` primeiro. A configuração instala no diretório Git um hook de commit obtido da cópia local de `origin/main`. Se a política base não reconhecer sua chave ou seu ambiente, a configuração exibe uma solicitação pública de cadastro para compartilhar e enviar para revisão. Após o merge, busque a base atualizada e execute a configuração novamente. Nunca compartilhe sua chave privada. Quem não tem um dispositivo cadastrado pode executar `npm test` e usar a CI normal.

Nos PRs do mesmo repositório destinados à branch `main`, [nosso workflow](.github/workflows/test.yml) verifica o recibo antes de alocar recursos para a matriz de testes. Um job separado sempre verifica os tipos. PRs de forks, recibos ausentes ou inválidos e alterações protegidas acionam os seis jobs. Cada push para `main` executa testes independentes no Linux, Windows e macOS Intel com Node 22 e 24, pois o sucesso local não garante o funcionamento em todas as plataformas.

## Saiba mais

- [Integração com o GitHub Actions](docs/github-actions.md) aborda instalação, automação e funcionamento da CI de contingência.
- [Protocolo de recibos e política](docs/protocol.md) especifica os dados de entrada e as regras de aceitação.
- [Integração com agentes](docs/agents.md) explica os comandos de status em JSON e as instruções do repositório para agentes de programação.
- [Histórico de alterações](CHANGELOG.md) lista as versões e as notas de atualização.
- [Segurança](SECURITY.md) aborda a guarda das chaves, a revisão e as limitações.

Distribuído sob a licença [Apache-2.0](LICENSE).
