# Servidor local sin caché (así cada cambio se ve al recargar).
# Uso: python servidor.py [puerto]
import sys, os, http.server, functools

class SinCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8124
carpeta = os.path.dirname(os.path.abspath(__file__))
handler = functools.partial(SinCache, directory=carpeta)
print(f'Visor en http://localhost:{port}  (Ctrl+C para cerrar)')
http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
