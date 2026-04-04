from flask import Flask, request, render_template, send_file, jsonify, session, redirect, url_for
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash
from io import BytesIO
import os, sys, secrets

sys.path.insert(0, os.path.dirname(__file__))
from helpers import ai, summarize_pdf

# ------------------ APP ------------------
app = Flask(__name__)
app.secret_key = secrets.token_hex(16)

app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///luna.db'
db = SQLAlchemy(app)

FILE_GEN = ["pdf", "genera"]

UPLOAD_FOLDER = "uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# ------------------ MODEL ------------------
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(50), unique=True, nullable=False)
    password = db.Column(db.String(200), nullable=False)

# crea DB
with app.app_context():
    db.create_all()

# ------------------ CHAT STORAGE ------------------
user_chats = {}  # {user_id: [(sender, msg)]}


# ------------------ REGISTER ------------------
@app.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '').strip()
        confirm_password = request.form.get('confirm_password', '').strip()

        if not username or not password:
            return render_template('register.html', error="Compila tutti i campi")

        if password != confirm_password:
            return render_template('register.html', error="Le password non coincidono")

        if User.query.filter_by(username=username).first():
            return render_template('register.html', error="Username già esistente")

        hashed_password = generate_password_hash(password)

        new_user = User(
            username=username,
            password=hashed_password
        )

        db.session.add(new_user)
        db.session.commit()

        return redirect(url_for('login'))

    return render_template('register.html')


# ------------------ LOGIN ------------------
@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '').strip()

        user = User.query.filter_by(username=username).first()

        if not user or not check_password_hash(user.password, password):
            return render_template('login.html', error="Credenziali non valide")

        session['user_id'] = user.id
        session['username'] = user.username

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
    if 'user_id' not in session:
        return redirect(url_for('login'))

    user_id = session['user_id']
    username = session['username']

    chat_history = user_chats.get(user_id, [])

    is_ajax = request.headers.get("X-Requested-With") == "XMLHttpRequest"

    if request.method == 'POST':
        user_message = request.form.get('message', '').strip()
        pdf_file = request.files.get('pdf_file')

        # ---------- PDF UPLOAD ----------
        if pdf_file and pdf_file.filename != '':
            filepath = os.path.join(UPLOAD_FOLDER, pdf_file.filename)
            pdf_file.save(filepath)

            summary, out_pdf_path = summarize_pdf(filepath)

            chat_history.append(('user', f"[PDF: {pdf_file.filename}]"))
            chat_history.append(('ai', "PDF pronto"))

            user_chats[user_id] = chat_history

            if is_ajax:
                with open(out_pdf_path, "rb") as f:
                    pdf_bytes = f.read().hex()

                return jsonify({
                    'messages': [{'sender': 'ai', 'message': "PDF pronto"}],
                    'download': os.path.basename(out_pdf_path),
                    'pdf_bytes': pdf_bytes
                })

            return send_file(out_pdf_path, as_attachment=True)

        # ---------- MESSAGGI ----------
        elif user_message:
            chat_history.append(('user', user_message))

            # RISPOSTA AI
        else:
            reply = ai(user_message, chat_history)

            chat_history.append(('ai', reply))
            user_chats[user_id] = chat_history

            if is_ajax:
                return jsonify({
                    'messages': [{'sender': 'ai', 'message': reply}]
                })

    return render_template('home.html', chat_history=chat_history, username=username)


# ------------------ RUN ------------------
if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5050, debug=True)