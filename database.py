import sqlite3
from werkzeug.security import generate_password_hash, check_password_hash

conn = sqlite3.connect("database.db", check_same_thread=False)
db = conn.cursor()

def init():
    db.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        email TEXT UNIQUE,
        passwordHash TEXT
    );
    """)

    db.execute("""
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_email TEXT,
        sender TEXT,
        message TEXT
    );
    """)

    conn.commit()

def newUser(name, email, password):
    db.execute("SELECT email FROM users WHERE email = ?", (email,))
    existing_user = db.fetchone()
    if existing_user:
        return 1
    passwordHash = generate_password_hash(password, method='pbkdf2:sha256', salt_length=16)
    db.execute("INSERT INTO users (name, email, passwordHash) VALUES (?, ?, ?)", (name, email, passwordHash))
    conn.commit()
    return 0

def login(email, password):
    db.execute("SELECT name, passwordHash FROM users WHERE email = ?", (email,))
    user = db.fetchone()
    if not user:
        return 1
    name, pwhash = user
    if not check_password_hash(pwhash, password):
        return 2
    return 0, name

def save_message(email, sender, message):
    db.execute(
        "INSERT INTO messages (user_email, sender, message) VALUES (?, ?, ?)",
        (email, sender, message)
    )
    conn.commit()


def get_chat_history(email):
    db.execute(
        "SELECT sender, message FROM messages WHERE user_email = ? ORDER BY id ASC",
        (email,)
    )
    return db.fetchall()

# Bro fai al volo ste due funzioni

def is_email_registered(email):
    pass

def register_user(name, email, password):
    pass
