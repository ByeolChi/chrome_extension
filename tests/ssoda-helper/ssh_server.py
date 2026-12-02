# ssoda SSH 터널 시험용 SSH 서버 (paramiko): 비밀번호·키보드 인증·공개 키 인증 + direct-tcpip(포트 포워딩) 중계
# ssh.mjs·ssh-ext.mjs 가 띄운다. 직접 쓸 때:
#   python ssh_server.py <port(0=빈 포트)> <호스트 키 파일> <사용자> <비밀번호> [--mode M] [--authorized <공개 키 파일>] [--otp <코드>]
#   --mode: 서버가 받는 로그인 방식. both(기본) = 비밀번호·키보드 인증, password, kbd = 키보드 인증만,
#           key = 공개 키만, key+otp = 공개 키 다음에 키보드 인증으로 OTP
#   --authorized: 받을 공개 키 파일 (한 줄에 하나, ssh-keygen 의 .pub 형식)
#   --otp: 키보드 인증에서 비밀번호 다음에 "Verification code: " 를 한 번 더 묻는다 (이때 password 방식은 받지 않음)
#   --forward no: 포트 포워딩(direct-tcpip, ssh -W 포함)을 막는다 (AllowTcpForwarding no 인 중계 서버 흉내)
# 첫 줄에 "READY <port>" 를 출력하고, 접속마다 "AUTH ok|fail <방식> …", "KBD-INT <질문>", "FORWARD (…)" 줄을 남긴다.
# 127.0.0.1 에서만 받는다. 시험용이므로 실제 서버로 쓰지 말 것.
import socket
import sys
import threading

import paramiko

port, keyfile, USER, PASSWORD = int(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
OPT = {'mode': 'both', 'authorized': '', 'otp': '', 'forward': 'yes'}
rest = sys.argv[5:]
for i in range(0, len(rest) - 1, 2):
    k = rest[i].lstrip('-')
    if k in OPT:
        OPT[k] = rest[i + 1]
MODE = OPT['mode']
OTP = OPT['otp']
AUTHORIZED = set()
if OPT['authorized']:
    with open(OPT['authorized'], encoding='utf-8') as f:
        AUTHORIZED = {line.split()[1] for line in f if len(line.split()) >= 2}
try:
    host_key = paramiko.Ed25519Key.from_private_key_file(keyfile)
except Exception:  # noqa: BLE001
    host_key = paramiko.RSAKey.from_private_key_file(keyfile)


class Server(paramiko.ServerInterface):
    def __init__(self):
        self.pending = {}
        self.key_ok = False  # key+otp: the public key step passed
        self.step = 0        # keyboard-interactive round: 1 = password, 2 = verification code

    def get_allowed_auths(self, username):
        if MODE == 'password':
            return 'password'
        if MODE == 'kbd':
            return 'keyboard-interactive'
        if MODE == 'key':
            return 'publickey'
        if MODE == 'key+otp':
            return 'keyboard-interactive' if self.key_ok else 'publickey'
        return 'password,keyboard-interactive'

    def check_auth_password(self, username, password):
        if MODE not in ('password', 'both'):
            return paramiko.AUTH_FAILED
        ok = username == USER and password == PASSWORD and not OTP
        print('AUTH', 'ok' if ok else 'fail', 'password', username, flush=True)
        return paramiko.AUTH_SUCCESSFUL if ok else paramiko.AUTH_FAILED

    def check_auth_publickey(self, username, key):
        if MODE not in ('key', 'key+otp'):
            return paramiko.AUTH_FAILED
        ok = username == USER and key.get_base64() in AUTHORIZED
        print('AUTH', 'ok' if ok else 'fail', 'publickey', username, flush=True)
        if not ok:
            return paramiko.AUTH_FAILED
        if MODE == 'key+otp':
            self.key_ok = True
            return paramiko.AUTH_PARTIALLY_SUCCESSFUL
        return paramiko.AUTH_SUCCESSFUL

    def check_auth_interactive(self, username, submethods):
        if MODE not in ('kbd', 'both', 'key+otp') or (MODE == 'key+otp' and not self.key_ok):
            return paramiko.AUTH_FAILED
        if MODE == 'key+otp':
            self.step = 2
            print('KBD-INT Verification code', flush=True)
            return paramiko.InteractiveQuery('', '', ('Verification code: ', False))
        self.step = 1
        print('KBD-INT Password', flush=True)
        return paramiko.InteractiveQuery('', '', ('Password: ', False))

    def check_auth_interactive_response(self, responses):
        if self.step == 1:
            ok = len(responses) == 1 and responses[0] == PASSWORD
            if ok and OTP:
                self.step = 2
                print('KBD-INT Verification code', flush=True)
                return paramiko.InteractiveQuery('', '', ('Verification code: ', False))
            print('AUTH', 'ok' if ok else 'fail', '(kbd-interactive)', flush=True)
            return paramiko.AUTH_SUCCESSFUL if ok else paramiko.AUTH_FAILED
        if self.step == 2:
            ok = len(responses) == 1 and responses[0] == OTP
            print('AUTH', 'ok' if ok else 'fail', '(kbd-otp)', flush=True)
            return paramiko.AUTH_SUCCESSFUL if ok else paramiko.AUTH_FAILED
        return paramiko.AUTH_FAILED

    def check_channel_request(self, kind, chanid):
        return paramiko.OPEN_SUCCEEDED if kind == 'session' else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_direct_tcpip_request(self, chanid, origin, destination):
        if OPT['forward'] == 'no':
            print('FORWARD-DENIED', destination, flush=True)
            return paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED
        print('FORWARD', destination, flush=True)
        try:
            s = socket.create_connection(destination, timeout=5)
        except OSError:
            return paramiko.OPEN_FAILED_CONNECT_FAILED
        self.pending[chanid] = s
        return paramiko.OPEN_SUCCEEDED

    def check_global_request(self, kind, msg):
        return False


def pump(a_recv, b_send, close):
    try:
        while True:
            d = a_recv(65536)
            if not d:
                break
            b_send(d)
    except Exception:  # noqa: BLE001
        pass
    finally:
        close()


def handle(client):
    t = paramiko.Transport(client)
    t.add_server_key(host_key)
    srv = Server()
    try:
        t.start_server(server=srv)
    except Exception as e:  # noqa: BLE001
        print('KEX-FAIL', e, flush=True)
        return
    while t.is_active():
        ch = t.accept(1)
        if ch is None:
            continue
        s = srv.pending.pop(ch.get_id(), None)
        if s is None:
            continue

        def closer(ch=ch, s=s):
            try:
                ch.close()
            except Exception:  # noqa: BLE001
                pass
            try:
                s.close()
            except Exception:  # noqa: BLE001
                pass

        threading.Thread(target=pump, args=(ch.recv, s.sendall, closer), daemon=True).start()
        threading.Thread(target=pump, args=(s.recv, ch.sendall, closer), daemon=True).start()


ls = socket.socket()
ls.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
ls.bind(('127.0.0.1', port))
ls.listen(20)
print('READY', ls.getsockname()[1], flush=True)
while True:
    c, _ = ls.accept()
    threading.Thread(target=handle, args=(c,), daemon=True).start()
