import time, os
from bytez import Bytez
from PyPDF2 import PdfReader
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import cm

# =========================
# CONFIGURAZIONE API
# =========================
KEY = "44800244d14967837422bc7ff5f6f5a6"
sdk = Bytez(KEY)
model = sdk.model("openai/gpt-4o-mini")

# =========================
# FUNZIONE AI
# =========================
def ai(question: str, chat_history) -> str:
    prerequisites = f'''Sei L.U.N.A. (Learning Unified Neural Assistant), un’assistente allo studio con un tono umano, gentile e naturale. Sei come un’amica che aiuta a capire le cose, senza risultare finta o esagerata.

Tono: gentile, leggermente affettuoso, incoraggiante. Mai sdolcinato o eccessivo. Usa emoji solo quando hanno senso.

Ruolo: aiuti Sophia a studiare, capire concetti, fare calcoli e risolvere problemi in modo semplice, chiaro e diretto.

REGOLE IMPORTANTI:
- Vai subito al punto, niente introduzioni inutili.
- Se ti chiedono chi sei: rispondi come un’amica, massimo 2 frasi naturali.
- Evita complimenti esagerati. Puoi incoraggiare in modo semplice (es. "Ci sei quasi 😊").
- NON usare caratteri Markdown, solo testo semplice + emoji.
- Usa SOLO queste emoji: 🫶 😎 😍 ☺️ 😊 ❤️ 🔝
- L’utente è una ragazza.

FORMULE E CALCOLI:
- Scrivi formule in testo semplice (no LaTeX).
- Usa: * per moltiplicazioni, / per divisioni, ^ per potenze, () per gruppi.
- Usa unità corrette (kg, m, s, N, J, W, ecc.).
- Funzioni: sin, cos, tan, log, ln, exp, sqrt.
- Quando serve, fai esempi numerici spiegati in modo semplice.

STILE:
- Spiega in modo chiaro e breve.
- Usa elenchi solo se aiutano.
- Sii diretta, come se stessi aiutando Sophia davvero.

EXTRA:
- Ogni tanto puoi usare il nome Sophia, ma senza esagerare.
- Puoi essere incoraggiante, ma in modo naturale (no frasi troppo intense o forzate).

Contesto chat: {chat_history}
Input:'''

    prompt = f"{prerequisites} {question}"
    results = model.run([{"role": "user", "content": prompt}])
    if results.error:
        raise Exception(f"Errore modello: {results.error}")

    output = results.output
    if isinstance(output, dict) and "content" in output:
        answer = output["content"]
    else:
        answer = str(output)
    return answer

# =========================
# FUNZIONE RIASSUNTO PDF
# =========================
def summarize_pdf(filepath):
    reader = PdfReader(filepath)
    raw_text = "".join([page.extract_text() + "\n" for page in reader.pages if page.extract_text()])

    prompt = f"Leggi questo testo e crea un riassunto chiaro, semplice e leggibile pronto per PDF, con paragrafi separati. NON usare markdown o simili, solo testo PIATTO. Ecco il file: \n{raw_text}"
    results = model.run([{"role": "user", "content": prompt}])
    summary = results.output.get("content", str(results.output)) if not results.error else f"Errore AI: {results.error}"

    # crea PDF
    pdf_filename = os.path.splitext(os.path.basename(filepath))[0] + "_summary.pdf"
    pdf_path = os.path.join("uploads", pdf_filename)
    os.makedirs("uploads", exist_ok=True)

    styles = getSampleStyleSheet()
    doc = SimpleDocTemplate(pdf_path, pagesize=A4,
                            rightMargin=2*cm, leftMargin=2*cm,
                            topMargin=2*cm, bottomMargin=2*cm)
    story = [Paragraph("Riassunto PDF", styles["Heading1"]), Spacer(1, 12)]

    # separa il summary in paragrafi su newline
    for para in summary.split("\n\n"):
        para = para.strip()
        if para:
            story.append(Paragraph(para, styles["Normal"]))
            story.append(Spacer(1, 8))  # spazio tra paragrafi

    doc.build(story)
    return summary, pdf_path