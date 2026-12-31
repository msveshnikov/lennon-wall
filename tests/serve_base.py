import http.server,functools,sys
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),functools.partial(type('Q',(http.server.SimpleHTTPRequestHandler,),{'log_message':lambda *a:None}),directory=sys.argv[2])).serve_forever()
