# Proof CI

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Español** | [Français](README.fr.md) | [Português (Brasil)](README.pt-BR.md)

![Proof CI reduce el gasto en CI cerca de un 90 %. En un ejemplo de 1.000 actualizaciones de solicitudes de incorporación de cambios, GitHub pasa de 180 a 10 dólares y Vercel (piloto) de 70 a 14. El total baja de 250 a 24 dólares.](assets/hero.png)

**Ahorra el coste de repetir en GitHub Actions las pruebas que acabas de pasar en un equipo de confianza.**

Con Proof CI, los desarrolladores y agentes de programación pueden firmar los resultados de las pruebas locales al hacer un commit en un equipo registrado. GitHub Actions verifica la firma en segundos y omite los pasos de instalación, compilación y pruebas que ya se han completado. En nuestros repositorios, esto reduce el gasto en CI alojada alrededor de un 90 % y más de un 99 % en las matrices de pruebas más exigentes.

[Por qué usar Proof CI](#por-qué-usar-proof-ci) | [Cuánto puedes ahorrar](#cuánto-puedes-ahorrar) | [Cómo funciona](#cómo-funciona) | [Modelo de confianza](#modelo-de-confianza) | [Inicio rápido](#añadir-proof-ci-a-otro-proyecto) | [Comandos](#comandos)

## Por qué usar Proof CI

Antes era fácil olvidarse de la factura de la integración continua (CI) en la nube. Cuando las personas escriben y suben el código a su ritmo, incluso los equipos muy activos generan un número moderado de commits y pull requests (PR) al día. Compensaba ejecutar todas las pruebas en GitHub con cada actualización.

Los agentes de programación han cambiado las cuentas. Cuando escriben parches, corrigen fallos y abren y actualizan PR, un solo repositorio puede acumular cientos de commits y actualizaciones de PR en un día. El coste de la CI en la nube crece al ritmo de la actividad de los agentes.

Tampoco podemos desactivar la CI. Con tantos cambios, las comprobaciones automáticas mantienen estable el código. Hay que seguir ejecutando las pruebas, pero podemos ahorrarnos el coste de repetirlas en la nube una vez que han pasado en local.

Proof CI delega parte de la verificación en equipos de confianza que ya pagas. En la rama base, guarda una política de confianza con las claves de firma, los comandos de prueba y los entornos autorizados. Cuando un agente o desarrollador hace un commit en un equipo registrado, un hook de Git ejecuta las comprobaciones aprobadas y guarda un comprobante firmado en el mensaje del commit. GitHub Actions verifica la firma en segundos y evita repetir el trabajo. Si la PR viene de un fork, la clave no está autorizada, el comprobante ha caducado, la base ha cambiado o se han modificado archivos protegidos, se ejecuta la CI habitual en la nube.

En este repositorio, la PR de la versión 0.3.0 [omitió los seis trabajos de prueba](https://github.com/ObservedObserver/proof-ci/actions/runs/51255915911) tras verificar el comprobante en 8 segundos.

## Cuánto puedes ahorrar

### GitHub Actions

![Comparación de minutos facturados por GitHub. Con Proof CI, las ejecuciones de 10, 30 y 60 minutos pasan a 1 minuto, con ahorros del 90 %, 96,7 % y 98,3 %.](assets/savings.png)

GitHub factura cada trabajo por minutos completos. Verificar un comprobante lleva unos segundos, así que se factura un minuto de Linux tanto si las pruebas duran diez minutos como si duran dos horas.

Con agentes que suben cambios todo el día, puedes llegar a 1.000 ejecuciones de CI para PR en una o dos semanas, mucho antes de que pase un año. Estos son los costes de 1.000 actualizaciones de PR en un repositorio privado.

| CI por actualización | Sin Proof CI | Con comprobante válido | Ahorro |
| --- | ---: | ---: | ---: |
| 10 min en Linux | $60 | $6 | 90% |
| 30 min en Linux | $180 | $6 | 96.7% |
| 60 min en Linux | $360 | $6 | 98.3% |
| 60 min en cada sistema (Linux, Windows y macOS) | $4,680 | $6 | 99.87% |

Las cifras se basan en las [tarifas de GitHub](https://docs.github.com/en/billing/reference/actions-runner-pricing) de diciembre de 2026, sin descontar los minutos incluidos en el plan. El precio por minuto es de 0,006 dólares en Linux, 0,010 en Windows y 0,062 en macOS. La última fila supone que una ejecución local de confianza que supera las pruebas cubre las tres plataformas. Esto encaja con equipos cuyos agentes ya validan cada plataforma en entornos locales aislados. Si necesitas la CI para cubrir otras plataformas, mantén esos trabajos en GitHub y ahorra en la que pruebas en local. Puedes decidirlo para cada comprobación.

El ahorro real depende de cuántas ejecuciones tengan un comprobante válido. Las que carezcan de él y las comprobaciones que mantengas en GitHub cuestan lo mismo que antes. En los repositorios públicos con ejecutores estándar gratuitos, ahorras tiempo de espera y ejecución.

### Vercel (piloto)

Vercel también factura las compilaciones por minutos completos, [desde 0,014 dólares por minuto](https://vercel.com/docs/pricing) en una máquina estándar. El [piloto de vistas previas](docs/vercel.md) compila las PR en borrador en tu equipo y sube el resultado. Vercel solo procesa la subida. Estimamos que se factura un minuto, con lo que una compilación de cinco minutos pasa de 0,070 a 0,014 dólares, un 80 % menos. El piloto también ejecuta dos trabajos breves en GitHub por cada push, unos 0,004 dólares en total. Cuando la PR está lista para revisión, Vercel vuelve a compilar desde el código fuente como de costumbre.

La factura del inicio suma ambos servicios para 1.000 actualizaciones, cada una con 30 minutos de CI en Linux y cinco de vista previa del borrador. GitHub pasa de 180 a 10 dólares, de los cuales 6 corresponden a la verificación de comprobantes y 4 a las vistas previas. Vercel pasa de 70 a 14 dólares.

## Cómo funciona

![Al hacer un commit, se ejecutan las pruebas locales y se firma el resultado satisfactorio. Tras el push, GitHub verifica la firma. Si es válida, se omite la CI completa y se factura 1 minuto. En caso contrario, se ejecuta toda la CI habitual.](assets/how-it-works.png)

Como el comprobante viaja en el propio mensaje del commit, no necesitas alojar ningún servicio ni subirlo a un sistema externo. En GitHub Actions, el verificador examina directamente el evento de GitHub y los objetos Git locales sin ejecutar nunca código de la PR.

El comprobante ocupa una línea del mensaje del commit. Este ejemplo corresponde a la versión 0.3.0 y muestra la firma abreviada.

```text
Proof-CI: v2.unit.0.0.1798003467.DstEDKUH5F...UZLLBA
```

La firma cubre el repositorio, la comprobación, el commit base, el árbol de archivos, la política, la clave, el entorno, la hora y el resultado. Cualquier discrepancia activa la CI completa. Consulta las reglas exactas en el [protocolo de comprobantes](docs/protocol.md).

### Qué commits pueden omitir la CI

![Antes de iniciar la CI, Proof CI comprueba para cada commit si el firmante es de confianza, la versión de CI está al día y el código es idéntico. Si se cumplen las tres condiciones, se omite la CI y se factura 1 minuto. Si falla alguna, se ejecuta toda la CI.](assets/routing.png)

Proof CI comprueba cada commit de la PR antes de la CI habitual. Basta con que falle una comprobación para que se ejecute toda la CI. La confianza se concede a cada firmante, lo que permite que desarrolladores con y sin autorización trabajen en el mismo repositorio.

**Cada comprobante está vinculado a una versión de la CI.** La confianza en el firmante por sí sola no basta. El comprobante registra el commit base exacto y la política que se usaron en las pruebas. Si desde entonces ha cambiado el flujo de trabajo, el comando de prueba o cualquier otro contenido de la rama base, el comprobante deja de coincidir y se ejecuta la última versión de la CI al completo. Los resultados de configuraciones anteriores ya no sirven.

## Funciones

![En GitHub Actions, un comprobante válido permite omitir instalación, compilación y pruebas, y pasar de 30 minutos a 1. En el piloto de Vercel, las vistas previas de borradores se compilan en local y pasan de 5 minutos a 1. Hay firma automática, CI de respaldo y resultados JSON para agentes, sin servicios que alojar.](assets/features.png)

Proof CI solo requiere Node.js 22 o posterior y Git. No tiene dependencias de ejecución. La CLI no necesita un token de la API de GitHub y la CI nunca almacena secretos de firma.

## Modelo de confianza

Proof CI se basa en la delegación explícita de confianza y no ofrece atestación remota. La firma demuestra que el titular de una clave autorizada certificó que se superó una comprobación para un árbol de archivos, una base y una política concretos. No puede demostrar de forma independiente qué se ejecutó en un equipo controlado por el firmante.

Registra únicamente personas y equipos en los que confíes para certificar esos resultados. Mantén en GitHub las comprobaciones específicas de cada plataforma, las de publicación de versiones y las sensibles para la seguridad. Las PR de forks siempre ejecutan toda la CI en la nube. Lee la [guía de seguridad](SECURITY.md) antes de permitir que se omitan comprobaciones.

## Añadir Proof CI a otro proyecto

Instala primero un paquete de la CLI que hayas revisado. En el repositorio de Proof CI, cambia a la etiqueta `v0.3.0`, ejecuta `npm pack` e instala el paquete globalmente con `npm install --global ./proof-ci-0.3.0.tgz`. Luego, en un proyecto Node con origin en GitHub y un archivo de bloqueo de npm, ejecuta lo siguiente.

```sh
proof-ci init --tree --workflow
```

Revisa la política y el [flujo de trabajo](docs/github-actions.md) generados. Comprueba que tanto el comando local como el de respaldo se ajusten a tus pruebas. Integra la PR de configuración mediante la CI habitual y ejecuta `git fetch origin main` y `proof-ci install` en cada clon de confianza. Si ya tienes un flujo de pruebas, omite `--workflow` e incorpora el verificador a ese trabajo.

Consulta la [guía de hooks de Git](docs/hooks.md) para activar la firma del árbol de archivos por comprobación y registrar las claves de los desarrolladores. Tras la instalación, tú y tus agentes podéis hacer commits, subir cambios y abrir PR como siempre. El resultado firmado viaja en un breve campo al final del mensaje del commit (trailer de Git). Si la comprobación depende de la identidad exacta del commit, usa el modo siguiente.

## Modo de commit exacto

En un proyecto que controles, inicializa la política con el nombre exacto del repositorio en GitHub.

```sh
proof-ci init example/widget
```

Se crea una clave privada local si hace falta y se guarda en `.proof-ci.json` la clave pública, una comprobación `unit`, el sistema operativo actual, la arquitectura de CPU y la versión exacta de Node. Revisa el comando generado (por defecto, `node --test`), comprueba que falle si no encuentra pruebas y mantén los comandos locales y de CI sincronizados.

Haz un commit con la política e [instala el flujo de trabajo](docs/github-actions.md) en la rama de destino mediante la CI habitual. Después, en una rama cuyo historial incluya el último commit base, guarda los cambios en un commit, prepara las dependencias y ejecuta lo siguiente.

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` envía los registros de las pruebas a stderr en tiempo real y escribe un único comentario HTML en stdout. Pégalo en una línea aparte en la descripción de la PR. Contiene un comprobante público firmado y vinculado a ese commit, por lo que cada nuevo commit requiere otro comprobante. Si falta, ha caducado o no es válido, se mantiene la CI habitual.

Para probar solo en local, indica una rama base local con commits, por ejemplo `--base main`. La CLI nunca sube ramas ni edita PR.

## Comandos

| Comando | Función |
| --- | --- |
| `proof-ci init [OWNER/REPO] [--tree] [--workflow]` | Deduce el repositorio de GitHub a partir de origin. Opcionalmente, habilita los trailers y genera un flujo de trabajo. |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | Configura las comprobaciones automáticas. Los valores predeterminados son `unit` y `origin/main`. |
| `proof-ci uninstall` | Elimina el hook gestionado por Proof CI y la configuración local. |
| `proof-ci prepare` | Ejecuta o reutiliza las comprobaciones de los cambios preparados para el commit y devuelve JSON para los [agentes](docs/agents.md). |
| `proof-ci status` | Verifica los trailers del HEAD actual frente a la base local configurada y devuelve JSON. |
| `proof-ci keygen` | Crea una clave de firma si no existe y escribe solo la clave pública en stdout. |
| `proof-ci run CHECK --base REF` | Ejecuta una comprobación aprobada desde la raíz del repositorio Git. Si se supera, firma el resultado y muestra su marcador. |
| `proof-ci verify CHECK --base REF` | Contrasta el comprobante de la caché local con la copia de trabajo actual. Un código de salida distinto de cero indica que no se puede reutilizar. |
| `proof-ci marker CHECK --base REF` | Verifica el comprobante en caché y lo muestra como marcador de comentario para la PR. |
| `proof-ci body CHECK --base REF` | Lee la descripción de la PR de stdin, sustituye el marcador de esa comprobación y escribe la descripción actualizada en stdout. |

La clave de firma predeterminada está en `~/.proof-ci/signing.pem`. Para usar una clave dedicada, asigna a `PROOF_CI_KEY` la ruta de un archivo privado **fuera de la copia de trabajo**. Los comprobantes se guardan en caché en `proof-ci/` dentro del directorio de Git para mantener los archivos generados fuera del árbol de trabajo.

## Vistas previas opcionales de Vercel

También puedes [configurar vistas previas de borradores](docs/vercel.md) para proyectos estáticos o de Next.js de confianza. Un hook pre-push independiente compila en Docker una instantánea del commit. Un flujo de la rama principal publica un enlace de vista previa y el estado del commit. Si no hay una vista previa coincidente o la PR se marca como lista para revisión, Vercel se encarga de la compilación. El piloto necesita acceso a GitHub y Vercel desde el equipo de desarrollo y es independiente del flujo de comprobantes de pruebas.

## Desarrollo de Proof CI

En un clon de confianza de este repositorio con Node 22 o posterior y Git, ejecuta lo siguiente.

```sh
npm run setup
```

Las pruebas y el hook funcionan sin instalación global ni dependencias. El paso opcional `npm run typecheck` requiere ejecutar primero `npm ci`. La configuración instala en el directorio de Git un hook de commit obtenido de la copia local de `origin/main`. Si la política base no reconoce tu clave o entorno, se muestra una solicitud pública de registro para compartirla y someterla a revisión. Cuando se integre, descarga la base actualizada y repite la configuración. Nunca compartas la clave privada. Quienes no tengan un dispositivo registrado pueden ejecutar `npm test` y usar la CI habitual.

En las PR del mismo repositorio dirigidas a `main`, [nuestro flujo de trabajo](.github/workflows/test.yml) verifica el comprobante antes de asignar recursos a la matriz de pruebas. Otro trabajo siempre comprueba los tipos. Las PR de forks, los comprobantes ausentes o no válidos y los cambios protegidos activan los seis trabajos. Cada push a `main` ejecuta pruebas independientes en Linux, Windows y macOS Intel con Node 22 y 24, ya que una ejecución local satisfactoria no certifica todas las plataformas.

## Más información

- [Integración con GitHub Actions](docs/github-actions.md) explica la instalación, la automatización y el uso de la CI de respaldo.
- [Protocolo de comprobantes y política](docs/protocol.md) detalla los datos de entrada y las reglas de aceptación.
- [Integración con agentes](docs/agents.md) describe los comandos de estado en JSON y las instrucciones del repositorio para agentes de programación.
- [Historial de cambios](CHANGELOG.md) recoge las versiones y las notas de actualización.
- [Seguridad](SECURITY.md) trata la custodia de claves, la revisión y las limitaciones.

Distribuido bajo la licencia [Apache-2.0](LICENSE).
