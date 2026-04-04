from flask import Flask, request, render_template, jsonify, session, redirect
import os, sys
import database

sys.path.insert(0, os.path.dirname(__file__))
from helpers import ai

app = Flask(__name__)
app.secret_key = "super_secret_key" 

database.init()


@app.route('/', methods=['GET', 'POST'])
def home():
    if 'user_email' not in session:
        return redirect('/login')

    email = session['user_email']
    is_ajax = request.headers.get("X-Requested-With") == "XMLHttpRequest"

    new_msgs = []

    if request.method == 'POST':
        user_message = request.form.get('message', '').strip()

        if user_message:
            # prendi chat dell'utente
            chat_history = database.get_chat_history(email)
            chat_history = chat_history[-4:]

            # genera risposta
            reply = ai(user_message, chat_history)

            # salva DB
            database.save_message(email, 'user', user_message)
            database.save_message(email, 'ai', reply)

            if is_ajax:
                new_msgs.append({
                    'sender': 'ai',
                    'message': reply
                })
                return jsonify({'messages': new_msgs})

    # carica chat per render
    chat_history = database.get_chat_history(email)
    return render_template('home.html', chat_history=chat_history)


# =========================
# LOGIN
# =========================
@app.route('/login', methods=['GET', 'POST'])
def login_route():
    if request.method == 'POST':
        email = request.form.get('email')
        password = request.form.get('password')

        result = database.login(email, password)

        if result == 1:
            return "Email non registrata"
        if result == 2:
            return "Password sbagliata"

        # login ok
        _, name = result
        session['user_email'] = email
        session['user_name'] = name

        return redirect('/')

    return render_template('login.html')


# =========================
# LOGOUT
# =========================
@app.route('/logout')
def logout():
    session.clear()
    return redirect('/login')


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5050, debug=True)