from flask import Flask, request, render_template, send_file, jsonify, session, redirect, url_for
from io import BytesIO
import os, sys, secrets
import database, pdfgen
sys.path.insert(0, os.path.dirname(__file__))
from helpers import ai, summarize_pdf

app = Flask(__name__)
app.secret_key = secrets.token_hex(16)  # serve per identificare le sessioni
database.init()

FILE_GEN = ["pdf", "genera"]

UPLOAD_FOLDER = "uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# Dizionario per memorizzare chat per sessione
user_chats = {}  # { session_id: [('user', 'msg'), ('ai', 'reply')] }

# Dizionario semplice utenti (solo per esempio, senza password)
users_db = {}  # {username: { 'username': username }}


# ------------------ LOGIN ------------------
@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        if not username:
            return render_template('login.html', error="Inserisci un username valido")

        # Registrazione/creazione utente se non esiste
        if username not in users_db:
            users_db[username] = {'username': username}

        session['username'] = username
        session['id'] = secrets.token_hex(8)  # ID univoco della sessione
        return redirect(url_for('home'))

    return render_template('login.html')


# ------------------ LOGOUT ------------------
@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


# ------------------ HOME CHAT ------------------
@app.route('/', methods=['GET', 'POST'])
def home():
    if 'username' not in session:
        return redirect(url_for('login'))

    session_id = session['id']
    username = session['username']

    # Recupera o inizializza la chat dell'utente
    chat_history = user_chats.get(session_id, [])

    is_ajax = request.headers.get("X-Requested-With") == "XMLHttpRequest"
    new_msgs = []

    if request.method == 'POST':
        user_message = request.form.get('message', '').strip()
        pdf_file = request.files.get('pdf_file')

        # ---------- 1️⃣ Upload PDF ----------
        if pdf_file and pdf_file.filename != '':
            filepath = os.path.join(UPLOAD_FOLDER, pdf_file.filename)
            pdf_file.save(filepath)
            summary, out_pdf_path = summarize_pdf(filepath)

            chat_history.append(('user', f"[PDF caricato: {pdf_file.filename}]"))
            chat_history.append(('ai', "PDF pronto per il download"))
            user_chats[session_id] = chat_history

            if is_ajax:
                with open(out_pdf_path, "rb") as f:
                    pdf_bytes = f.read().hex()
                return jsonify({
                    'messages': [{'sender':'ai','message':"PDF pronto per il download"}],
                    'download': os.path.basename(out_pdf_path),
                    'pdf_bytes': pdf_bytes
                })

            return send_file(out_pdf_path, as_attachment=True, download_name=os.path.basename(out_pdf_path))

        # ---------- 2️⃣ Messaggio normale / Generazione PDF ----------
        elif user_message:
            chat_history.append(('user', user_message))
            if any(word in user_message.lower() for word in FILE_GEN):
                pdf_stream, docx_stream, _ = pdfgen.generate_study_pdf(
                    question=user_message,
                    chat_history=chat_history
                )
                chat_history.append(('ai', "PDF pronto per il download"))
                user_chats[session_id] = chat_history

                if is_ajax:
                    return jsonify({
                        'messages': [{'sender':'ai','message':"PDF pronto per il download"}],
                        'download': 'studio.pdf',
                        'pdf_bytes': pdf_stream.getvalue().hex()
                    })

                return send_file(
                    BytesIO(pdf_stream.getbuffer()),
                    as_attachment=True,
                    download_name="studio.pdf",
                    mimetype="application/pdf"
                )
            else:
                reply = ai(user_message, chat_history)
                database.logs(inString=user_message, outString=reply)
                chat_history.append(('ai', reply))
                user_chats[session_id] = chat_history

                if is_ajax:
                    return jsonify({'messages':[{'sender':'ai','message':reply}]})

    return render_template('home.html', chat_history=chat_history, username=username)


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5050, debug=True)