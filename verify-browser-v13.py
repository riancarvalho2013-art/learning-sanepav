
"""Full-checkout browser smoke + isolated restore. Requires Python Playwright and Node 24.
Never accepts an existing database or a remote URL. Uses an empty temporary DB only.
Run from repository root: python verify-browser-v13.py
"""
import json, os, pathlib, secrets, socket, subprocess, tempfile, time, urllib.request, urllib.error, shutil
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent
NODE = os.getenv('LEARNING_NODE', 'node')

assert subprocess.check_output([NODE, '--version'], text=True).startswith('v24.'), 'Use Node.js 24'
subprocess.run([NODE, 'build.mjs'], cwd=ROOT, check=True)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


opener = urllib.request.build_opener(NoRedirect())


def request(origin, path, body=None, cookie='', expect=200, form=False):
    if body is not None:
        from urllib.parse import urlencode
        raw = urlencode(body).encode() if form else json.dumps(body).encode()
    else:
        raw = None

    req = urllib.request.Request(
        origin + path,
        data=raw,
        headers={
            'Origin': origin,
            'Cookie': cookie,
            'Content-Type': 'application/x-www-form-urlencoded' if form else 'application/json'
        }
    )

    try:
        r = opener.open(req, timeout=10)
    except urllib.error.HTTPError as exc:
        r = exc

    with r:
        data = r.read()
        assert r.status == expect, (path, r.status, data[:300])
        return (
            json.loads(data) if r.headers.get_content_type() == 'application/json' else data
        ), r.headers


def start(database, key, logs):
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]

    origin = f'http://127.0.0.1:{port}'

    env = dict(
        os.environ,
        LEARNING_DB=str(database),
        NODE_ENV='test',
        SETUP_KEY=key
    )

    child = subprocess.Popen(
        [NODE, 'serve.mjs', '--port', str(port)],
        cwd=ROOT,
        env=env,
        stdout=logs,
        stderr=logs
    )

    try:
        for _ in range(150):
            if child.poll() is not None:
                raise RuntimeError('Servidor encerrou. Confira logs locais.')

            try:
                request(origin, '/readyz')
                return child, origin
            except (OSError, AssertionError):
                time.sleep(.1)

        raise RuntimeError('Readiness não atingida.')

    except BaseException:
        stop(child)
        raise


def stop(child):
    if child and child.poll() is None:
        child.terminate()

        try:
            child.wait(5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


with tempfile.TemporaryDirectory(prefix='learning-e2e-v13-') as tmp:
    p = pathlib.Path(tmp)

    primary = p / 'primary' / 'learning.sqlite'
    primary.parent.mkdir()

    external = p / 'recovery' / 'snapshot.sqlite'
    external.parent.mkdir()

    key = secrets.token_hex(32)
    password = secrets.token_hex(18)
    child = None

    with (p / 'server.log').open('w+') as logs:
        try:
            child, origin = start(primary, key, logs)

            _, headers = request(
                origin,
                '/ativar',
                {'code': key},
                expect=303,
                form=True
            )

            activation = headers['Set-Cookie'].split(';')[0]

            _, headers = request(
                origin,
                '/api/login',
                {
                    'name': 'QA Admin',
                    'email': 'qa-v13@example.test',
                    'password': password
                },
                cookie=activation
            )

            cookie = headers['Set-Cookie'].split(';')[0]

            company, _ = request(
                origin,
                '/api/v2/company',
                {'name': 'QA V13'},
                cookie
            )

            me, _ = request(origin, '/api/data', cookie=cookie)
            admin = me['me']['id']

            request(
                origin,
                '/api/v2/assignment',
                {
                    'person_id': admin,
                    'company_id': company['id'],
                    'revision': 0
                },
                cookie
            )

            course_title = 'Curso de validação Kirkpatrick'
            request(origin, '/api/course', {
                'title': course_title,
                'type': 'Leitura',
                'body': 'Conteúdo de validação do Kirkpatrick.',
                'minutes': 5,
                'companyId': company['id'],
            }, cookie)
            catalog, _ = request(origin, '/api/data', cookie=cookie)
            draft = next(course for course in catalog['courses']
                         if course['title'] == course_title)
            request(origin, '/api/courseState', {
                'id': draft['id'],
                'status': 'published',
                'revision': draft['revision'],
            }, cookie)

            with sync_playwright() as pw:
                launch = {'headless': True}

                if os.getenv('LEARNING_CHROMIUM'):
                    launch['executable_path'] = os.environ['LEARNING_CHROMIUM']

                browser = pw.chromium.launch(**launch)

                for width in (1440, 390):

                    ctx = browser.new_context(
                        viewport={'width': width, 'height': 900}
                    )

                    name, value = cookie.split('=', 1)

                    ctx.add_cookies([{
                        'name': name,
                        'value': value,
                        'url': origin,
                        'httpOnly': True
                    }])

                    tab = ctx.new_page()
                    errors = []

                    tab.on(
                        'pageerror',
                        lambda error: errors.append(str(error))
                    )

                    tab.set_default_timeout(10000)
                    tab.goto(origin)
                    tab.locator('aside nav').wait_for(state='attached')

                    def go(name):
                        button = tab.locator(
                            'aside nav button[data-id="' + name + '"]'
                        ).first

                        button.wait_for(state='attached')
                        button.evaluate('(e)=>e.click()')

                    # OKR — criação, publicação e progresso.

                    go('OKR')

                    tab.locator('#inside').get_by_role(
                        'heading',
                        name='Objetivos e resultados-chave',
                        exact=True
                    ).wait_for(state='visible')

                    if width == 1440:

                        tab.get_by_role(
                            'button',
                            name='Novo objetivo'
                        ).click()

                        tab.locator(
                            '#okr13Form [name=title]'
                        ).fill('Objetivo QA V13')

                        tab.locator(
                            '#okr13Form [name=krTitle]'
                        ).fill('Entregas')

                        tab.locator(
                            '#okr13Form [name=unit]'
                        ).fill('unidades')

                        tab.locator(
                            '#okr13Form button[type=submit]'
                        ).click()

                        tab.get_by_text(
                            'Objetivo QA V13',
                            exact=True
                        ).wait_for()

                        tab.get_by_role(
                            'button',
                            name='Publicar',
                            exact=True
                        ).click()

                        tab.locator(
                            '#okr13Form button[type=submit]'
                        ).click()

                        tab.get_by_role(
                            'button',
                            name='Registrar check-in'
                        ).click()

                        tab.locator(
                            '#okr13Form [name=value]'
                        ).fill('50')

                        tab.locator(
                            '#okr13Form [name=note]'
                        ).fill('Evidência QA')

                        tab.locator(
                            '#okr13Form button[type=submit]'
                        ).click()

                    objective = tab.locator('.okr-objective').filter(
                        has=tab.get_by_text(
                            'Objetivo QA V13',
                            exact=True
                        )
                    )

                    objective.locator(
                        'progress.okr-progress[value="50"]'
                    ).wait_for(state='visible')

                    print(f'PASS {width}px: OKR')

                    # Relatórios — indicadores e exportação.

                    go('Relatórios')

                    reports = tab.locator('#inside .r3-wrapper')

                    reports.get_by_role(
                        'tab',
                        name='Indicadores unificados',
                        exact=True
                    ).click()

                    reports.get_by_text(
                        'Catálogo e valores',
                        exact=True
                    ).wait_for(state='visible')

                    export = reports.get_by_role(
                        'link',
                        name='Exportar indicadores XLSX',
                        exact=True
                    )

                    expect(export).to_have_count(1)
                    expect(export).to_be_visible()

                    print(f'PASS {width}px: Relatórios')

                    # Pulse — conteúdo real, sem selecionar menu oculto.

                    pulse_data, _ = request(
                        origin,
                        '/api/lxp/v2/pulse',
                        cookie=cookie
                    )

                    assert isinstance(pulse_data['items'], list)

                    go('Pulse')

                    pulse = tab.locator('#inside .lxp-page')

                    expect(
                        pulse.get_by_role(
                            'heading',
                            name='Pulse de sentimentos',
                            exact=True
                        )
                    ).to_be_visible(timeout=15000)

                    metric = pulse.locator('.lxp-metric').filter(
                        has=tab.get_by_text(
                            'Pesquisas acessíveis',
                            exact=True
                        )
                    )
                    expect(
                        metric.locator('strong')
                    ).to_have_text(
                        str(len(pulse_data['items'])),
                        timeout=15000
                    )

                    expect(
                        pulse.locator('.lxp-error')
                    ).to_have_count(0)

                    print(f'PASS {width}px: Pulse')

                    # Kirkpatrick - permissões e curso da empresa de teste.

                    options, _ = request(
                        origin,
                        '/api/kirkpatrick/v7/options',
                        cookie=cookie
                    )

                    assert options['canManage'] is True

                    assert any(
                        c['id'] == company['id']
                        for c in options['companies']
                    ), 'Empresa QA não autorizada no Kirkpatrick'

                    course = next(
                        (
                            c for c in options['courses']
                            if c['id'] == draft['id']
                        ),
                        None
                    )

                    assert course is not None, 'Curso da empresa de teste ausente'

                    tasks, _ = request(
                        origin,
                        '/api/kirkpatrick/v7/transfer/tasks',
                        cookie=cookie
                    )

                    assert isinstance(tasks['items'], list)

                    summary, _ = request(
                        origin,
                        '/api/kirkpatrick/v7/summary?company='
                        + company['id']
                        + '&course='
                        + course['id'],
                        cookie=cookie
                    )

                    assert summary['companyId'] == company['id']
                    assert summary['courseId'] == course['id']

                    assert all(
                        level in summary
                        for level in ('n1', 'n2', 'n3', 'n4')
                    )

                    go('Eficácia dos treinamentos')

                    try:
                        panel = tab.locator('#inside .kp7-root')
                        panel.wait_for(state='visible')

                        panel.locator('#kp7-company').select_option(
                            company['id']
                        )

                        panel.locator('#kp7-course').select_option(
                            course['id']
                        )

                        result = panel.locator('#kp7-summary')

                        result.get_by_text(
                            'Indicadores e evidências · Kirkpatrick',
                            exact=True
                        ).wait_for(
                            state='visible',
                            timeout=15000
                        )

                        for label in (
                            'N1 · Reação',
                            'N1 · NPS',
                            'N2 · Aprendizagem',
                            'N3 · Aplicação',
                            'Nível 4 — Resultados observados'
                        ):
                            result.get_by_text(
                                label,
                                exact=True
                            ).wait_for(state='visible')

                        assert panel.locator(
                            '#kp7-company'
                        ).input_value() == company['id']

                        assert panel.locator(
                            '#kp7-course'
                        ).input_value() == course['id']

                    except Exception:
                        print('KIRKPATRICK - ERROS:', errors)
                        print(
                            'KIRKPATRICK - INTERFACE:',
                            tab.locator('#inside').inner_text()
                        )
                        raise

                    print(f'PASS {width}px: Kirkpatrick')

                    assert not errors, errors

                    ctx.close()

                    print(
                        f'PASS navegador real {width}px: '
                        'OKR, relatórios, Pulse, Kirkpatrick'
                    )

                browser.close()

            # Persistência real do OKR.

            stored, _ = request(
                origin,
                '/api/lxp/v2/okr',
                cookie=cookie
            )

            objective = next(
                (
                    item for item in stored['items']
                    if item['title'] == 'Objetivo QA V13'
                ),
                None
            )

            assert (
                objective is not None
                and objective['progress'] == 50
            ), 'OKR QA não persistiu 50%'

            print('PASS persistência: OKR com 50%')

            # Backup e integridade do snapshot.

            env = dict(
                os.environ,
                LEARNING_DB=str(primary),
                NODE_ENV='test'
            )

            subprocess.run(
                [
                    NODE,
                    'recovery-v13.mjs',
                    'create',
                    str(external),
                    '--test-same-device'
                ],
                cwd=ROOT,
                env=env,
                check=True
            )

            subprocess.run(
                [
                    NODE,
                    'recovery-v13.mjs',
                    'verify',
                    str(external)
                ],
                cwd=ROOT,
                env=env,
                check=True
            )

            subprocess.run(
                [
                    NODE,
                    'recovery-v13.mjs',
                    'restore-test',
                    str(external)
                ],
                cwd=ROOT,
                env=env,
                check=True
            )

            print('PASS integridade do snapshot')

            # Restauração isolada em um novo banco.

            stop(child)
            child = None

            restored = p / 'restored' / 'learning.sqlite'
            restored.parent.mkdir()

            shutil.copyfile(external, restored)

            child, origin = start(restored, key, logs)

            recovered, _ = request(
                origin,
                '/api/lxp/v2/okr',
                cookie=cookie
            )

            assert recovered == stored, 'Dados restaurados divergentes'

            # Segurança: requisição sem autenticação deve ser recusada.

            request(
                origin,
                '/api/lxp/v2/okr',
                expect=401
            )

            print(
                'PASS restauração: servidor real reiniciado sobre snapshot, '
                'OKR idêntico, autorização preservada'
            )

        except BaseException:
            logs.flush()
            logs.seek(0)
            print(logs.read()[-3000:])
            raise

        finally:
            stop(child)
