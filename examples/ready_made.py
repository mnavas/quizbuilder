"""The ready-made tests offered inside the app and on the website, in English and Spanish.
Edit the texts here and run `python3 examples/ready_made.py`; it writes web/public/examples/."""
import json
import pathlib

OUT = pathlib.Path(__file__).parent.parent / "web/public/examples"
OUT.mkdir(parents=True, exist_ok=True)

AGREE = {"en": ["Strongly disagree", "Disagree", "Neither", "Agree", "Strongly agree"],
         "es": ["Muy en desacuerdo", "En desacuerdo", "Ni uno ni otro", "De acuerdo", "Muy de acuerdo"]}
WELL = {"en": ["Poor", "Fair", "Good", "Very good", "Excellent"], "es": ["Mal", "Regular", "Bien", "Muy bien", "Excelente"]}


def scale(words, area, *prompts, lowest=1, reverse=False):
    n = len(words)
    vals = [lowest + (n - 1 - i if reverse else i) for i in range(n)]
    return [{"type": "scale", "prompt": p, "options": words,
             "correct_answer": {"area": area, "values": {"abcdefgh"[i]: v for i, v in enumerate(vals)}}} for p in prompts]


def mc(prompt, right, *wrong, at=0, why=None):
    options = list(wrong)
    options.insert(at % (len(wrong) + 1), right)
    q = {"type": "multiple_choice", "prompt": prompt, "options": options, "correct_answer": right}
    if why:
        q["explanation_json"] = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": why}]}]}
    return q


def tf(prompt, answer):
    return {"type": "true_false", "prompt": prompt, "correct_answer": "true" if answer else "false"}


def open_q(prompt):
    return {"type": "long_text", "prompt": prompt, "points": 0}   # a comment: nobody has to grade it


def block(title, qs):
    return {"title": title, "questions": qs}


T = {}

# ── Trivia night ──────────────────────────────────────────────────────────────
T["trivia-night"] = {"en": dict(title="Trivia night", description="Three rounds of five questions.", blocks=[
    block("Around the world", [
        mc("What is the capital of Australia?", "Canberra", "Sydney", "Melbourne", "Perth", at=2),
        mc("Which is the largest ocean?", "The Pacific", "The Atlantic", "The Indian", "The Arctic", at=1),
        mc("Which country is shaped like a boot?", "Italy", "Portugal", "Greece", "Norway", at=3),
        mc("How many colours does the flag of Japan have?", "2", "1", "3", "4", at=0),
        tf("The Galápagos Islands belong to Ecuador.", True)]),
    block("Animals and nature", [
        mc("How many hearts does an octopus have?", "3", "1", "2", "8", at=2),
        mc("What do pandas mostly eat?", "Bamboo", "Fish", "Fruit", "Insects", at=0),
        mc("Which is the largest animal that has ever lived?", "The blue whale", "The elephant", "The giant squid", "The white shark", at=1),
        mc("What do bees make honey from?", "Nectar", "Wax", "Pollen", "Water", at=3),
        tf("Penguins live at the North Pole.", False)]),
    block("Film, music and games", [
        mc("How many strings does a standard guitar have?", "6", "4", "5", "8", at=1),
        mc("Who directed Jurassic Park (1993)?", "Steven Spielberg", "James Cameron", "George Lucas", "Ridley Scott", at=2),
        mc("How many squares does a chessboard have?", "64", "48", "81", "100", at=0),
        mc("Which instrument has 88 keys?", "The piano", "The accordion", "The harp", "The organ", at=3),
        tf("In football, a goalkeeper can score a goal.", True)])]),
 "es": dict(title="Noche de trivia", description="Tres rondas de cinco preguntas.", blocks=[
    block("Alrededor del mundo", [
        mc("¿Cuál es la capital de Australia?", "Canberra", "Sídney", "Melbourne", "Perth", at=2),
        mc("¿Cuál es el océano más grande?", "El Pacífico", "El Atlántico", "El Índico", "El Ártico", at=1),
        mc("¿Qué país tiene forma de bota?", "Italia", "Portugal", "Grecia", "Noruega", at=3),
        mc("¿Cuántos colores tiene la bandera de Japón?", "2", "1", "3", "4", at=0),
        tf("Las islas Galápagos pertenecen a Ecuador.", True)]),
    block("Animales y naturaleza", [
        mc("¿Cuántos corazones tiene un pulpo?", "3", "1", "2", "8", at=2),
        mc("¿Qué comen sobre todo los pandas?", "Bambú", "Pescado", "Fruta", "Insectos", at=0),
        mc("¿Cuál es el animal más grande que ha existido?", "La ballena azul", "El elefante", "El calamar gigante", "El tiburón blanco", at=1),
        mc("¿Con qué hacen la miel las abejas?", "Con néctar", "Con cera", "Con polen", "Con agua", at=3),
        tf("Los pingüinos viven en el Polo Norte.", False)]),
    block("Cine, música y juegos", [
        mc("¿Cuántas cuerdas tiene una guitarra normal?", "6", "4", "5", "8", at=1),
        mc("¿Quién dirigió Jurassic Park (1993)?", "Steven Spielberg", "James Cameron", "George Lucas", "Ridley Scott", at=2),
        mc("¿Cuántas casillas tiene un tablero de ajedrez?", "64", "48", "81", "100", at=0),
        mc("¿Qué instrumento tiene 88 teclas?", "El piano", "El acordeón", "El arpa", "El órgano", at=3),
        tf("En el fútbol, el arquero puede meter un gol.", True)])])}

# ── Party ─────────────────────────────────────────────────────────────────────
T["how-well-do-you-know"] = {"en": dict(title="How well do you know Ana and Luis?", description="Whoever knows them best wins.", blocks=[block("", [
    mc("Where did they meet?", "At university", "At work", "At a party", "On a trip", at=1),
    mc("Who said “I love you” first?", "Ana", "Luis", "Both at once", at=0),
    mc("Who burns the rice?", "Luis", "Ana", "Neither of them", at=1),
    mc("Where was their first trip together?", "The beach", "The mountains", "Another country", "They got lost on the way", at=2),
    mc("Who takes longer to get ready?", "Luis", "Ana", at=0),
    tf("They have the same favourite film.", False)])]),
 "es": dict(title="¿Cuánto conoces a Ana y Luis?", description="Gana quien los conozca mejor.", blocks=[block("", [
    mc("¿Dónde se conocieron?", "En la universidad", "En el trabajo", "En una fiesta", "En un viaje", at=1),
    mc("¿Quién dijo primero “te amo”?", "Ana", "Luis", "Los dos a la vez", at=0),
    mc("¿A quién se le quema el arroz?", "A Luis", "A Ana", "A ninguno", at=1),
    mc("¿Cuál fue su primer viaje juntos?", "La playa", "La montaña", "Otro país", "Se perdieron en el camino", at=2),
    mc("¿Quién se demora más en arreglarse?", "Luis", "Ana", at=0),
    tf("Tienen la misma película favorita.", False)])])}

# ── Team survey ───────────────────────────────────────────────────────────────
T["team-survey"] = {"en": dict(title="How is work going?", description="A short team survey. Names aren't needed.", show_score="never", blocks=[block("", [
    *scale(AGREE["en"], "My work", "I know what is expected of me.", "I have what I need to do my work well."),
    *scale(AGREE["en"], "My work", "I often have more work than I can do.", reverse=True),
    *scale(AGREE["en"], "People", "I can say what I think without worrying.", "My colleagues help me when I need it.", "My manager listens to me."),
    *scale(AGREE["en"], "Future", "I am learning things that will be useful to me.", "I would recommend working here to a friend."),
    open_q("If you could change one thing, what would it be?")])]),
 "es": dict(title="¿Cómo va el trabajo?", description="Una encuesta corta para el equipo. No hace falta el nombre.", show_score="never", blocks=[block("", [
    *scale(AGREE["es"], "Mi trabajo", "Sé lo que se espera de mí.", "Tengo lo que necesito para trabajar bien."),
    *scale(AGREE["es"], "Mi trabajo", "Muchas veces tengo más trabajo del que puedo hacer.", reverse=True),
    *scale(AGREE["es"], "Las personas", "Puedo decir lo que pienso sin preocuparme.", "Mis colegas me ayudan cuando lo necesito.", "Mi jefatura me escucha."),
    *scale(AGREE["es"], "El futuro", "Estoy aprendiendo cosas que me van a servir.", "Recomendaría trabajar aquí a alguien cercano."),
    open_q("Si pudieras cambiar una sola cosa, ¿cuál sería?")])])}

# ── Course feedback ───────────────────────────────────────────────────────────
T["course-feedback"] = {"en": dict(title="How was the course?", description="Two minutes. Your name isn't needed.", show_score="never", blocks=[block("", [
    *scale(WELL["en"], "Content", "How useful was what you learned?", "How clear were the explanations?"),
    *scale(WELL["en"], "Organisation", "How was the pace?", "How were the place and the materials?"),
    *scale(AGREE["en"], "Overall", "I would recommend this course."),
    open_q("What did you like most?"), open_q("What would you change?")])]),
 "es": dict(title="¿Qué tal el curso?", description="Dos minutos. No hace falta tu nombre.", show_score="never", blocks=[block("", [
    *scale(WELL["es"], "Contenido", "¿Qué tan útil fue lo que aprendiste?", "¿Qué tan claras fueron las explicaciones?"),
    *scale(WELL["es"], "Organización", "¿Qué tal estuvo el ritmo?", "¿Qué tal estuvieron el lugar y los materiales?"),
    *scale(AGREE["es"], "En general", "Recomendaría este curso."),
    open_q("¿Qué fue lo que más te gustó?"), open_q("¿Qué cambiarías?")])])}

# ── Safety induction ──────────────────────────────────────────────────────────
SAFE = dict(passing_score_pct=80, allow_multiple_attempts=True, show_correct_answers="at_end", randomize_options=True)
T["safety-induction"] = {"en": dict(title="Safety induction", description="You need 80% to pass, and you can take it again.", **SAFE, blocks=[block("", [
    mc("You see a wet floor in a corridor. What do you do first?", "Warn others and mark the place", "Walk around it", "Leave it for the cleaning staff", at=1, why="The next person may not see it."),
    mc("The alarm sounds. What do you do?", "Leave by the nearest exit, without stopping for your things", "Finish what you were doing", "Take the lift", at=2, why="In a fire a lift can stop between floors."),
    mc("How do you lift a heavy box from the floor?", "Bending your knees, with your back straight", "Bending your back, with straight legs", "Quickly, in one pull", at=0),
    mc("A machine makes a strange noise. What do you do?", "Stop it and tell the person in charge", "Keep going until the shift ends", "Open it to have a look", at=2),
    mc("When do you report a small accident with nobody hurt?", "Always", "Only if somebody asks", "Never", at=1, why="It shows where the next one could happen."),
    tf("It is fine to block an emergency exit for a few minutes.", False),
    tf("A damaged cable should be taken out of use.", True)])]),
 "es": dict(title="Inducción de seguridad", description="Se aprueba con 80% y se puede repetir.", **SAFE, blocks=[block("", [
    mc("Ves el piso mojado en un pasillo. ¿Qué haces primero?", "Avisar y señalar el lugar", "Rodearlo", "Dejarlo para el personal de limpieza", at=1, why="La siguiente persona puede no verlo."),
    mc("Suena la alarma. ¿Qué haces?", "Salir por la salida más cercana, sin parar por tus cosas", "Terminar lo que estabas haciendo", "Tomar el ascensor", at=2, why="En un incendio el ascensor puede quedarse entre pisos."),
    mc("¿Cómo levantas una caja pesada del suelo?", "Doblando las rodillas, con la espalda recta", "Doblando la espalda, con las piernas rectas", "Rápido, de un tirón", at=0),
    mc("Una máquina hace un ruido raro. ¿Qué haces?", "Pararla y avisar a la persona encargada", "Seguir hasta terminar el turno", "Abrirla para mirar", at=2),
    mc("¿Cuándo se informa un accidente pequeño sin heridos?", "Siempre", "Solo si alguien pregunta", "Nunca", at=1, why="Muestra dónde puede pasar el siguiente."),
    tf("Se puede bloquear una salida de emergencia por unos minutos.", False),
    tf("Un cable dañado se debe dejar de usar.", True)])])}

# ── Practice for an exam ──────────────────────────────────────────────────────
PRACTICE = dict(show_correct_answers="per_question", allow_multiple_attempts=True, practice_enabled=True, randomize_questions=True)


def maths(t):
    return [
        mc(t[0], "24", "20", "30", "32", at=1, why="15% = 10% + 5% = 16 + 8 = 24."),
        mc(t[1], "x = 5", "x = 3", "x = 7", "x = 11", at=2, why="3x = 22 − 7 = 15, x = 5."),
        mc(t[2], "60 km/h", "50 km/h", "70 km/h", "75 km/h", at=0, why="150 ÷ 2.5 = 60."),
        mc(t[3], "48", "46", "50", "64", at=3, why="3 × 2 = 6, 6 × 2 = 12, 12 × 2 = 24, 24 × 2 = 48."),
        mc(t[4], "10", "7", "12", "14", at=1, why="6² + 8² = 36 + 64 = 100, √100 = 10."),
        mc(t[5], "1/2", "1/3", "2/3", "1/6", at=0, why="2, 4, 6: 3/6 = 1/2."),
        mc(t[6], "7/12", "2/7", "1/12", "5/12", at=2, why="4/12 + 3/12 = 7/12."),
        mc(t[7], "18", "15", "16", "20", at=3, why="4 × 16 = 64; 64 − (12 + 15 + 19) = 18."),
        mc(t[8], "80", "75", "85", "90", at=1, why="60 ÷ 0.75 = 80."),
        mc(t[9], "x² − 9", "x² + 9", "x² − 6x + 9", "x² − 6x − 9", at=2, why="(a + b)(a − b) = a² − b²."),
    ]


T["admission-practice"] = {"en": dict(title="Admission practice: numbers", description="You see the answer and the reason after each question.", **PRACTICE, blocks=[block("", maths([
    "What is 15% of 160?", "If 3x + 7 = 22, what is x?", "A bus travels 150 km in 2.5 hours. What is its average speed?",
    "Which number comes next? 3, 6, 12, 24, …", "A right triangle has legs of 6 and 8. How long is the hypotenuse?",
    "You roll a normal dice. What is the probability of an even number?", "What is 1/3 + 1/4?",
    "The average of four numbers is 16. Three of them are 12, 15 and 19. What is the fourth?",
    "After a 25% discount, a shirt costs 60. What did it cost before?", "What is (x + 3)(x − 3)?"]))]),
 "es": dict(title="Práctica de admisión: números", description="Verás la respuesta y el porqué después de cada pregunta.", **PRACTICE, blocks=[block("", maths([
    "¿Cuánto es el 15% de 160?", "Si 3x + 7 = 22, ¿cuánto vale x?", "Un bus recorre 150 km en 2 horas y media. ¿Cuál es su velocidad media?",
    "¿Qué número sigue? 3, 6, 12, 24, …", "Un triángulo rectángulo tiene catetos de 6 y 8. ¿Cuánto mide la hipotenusa?",
    "Lanzas un dado normal. ¿Cuál es la probabilidad de sacar un número par?", "¿Cuánto es 1/3 + 1/4?",
    "El promedio de cuatro números es 16. Tres de ellos son 12, 15 y 19. ¿Cuál es el cuarto?",
    "Con un descuento del 25%, una camisa cuesta 60. ¿Cuánto costaba antes?", "¿Cuánto es (x + 3)(x − 3)?"]))])}

# ── Observation form and skills practice ─────────────────────────────────────
# Every sentence is our own: nothing comes from a published test. No norms, no diagnosis.
# In the observation form a (sentence, 1) counts the other way round.
OBSERVE = {"en":("Observation form: at home and at school","For whoever knows the child: family, tutor or psychologist. Think of the last month. It describes what you see; it isn't a diagnosis. Use the child's code, not their name.",
 ["Never","Sometimes","Often","Almost always"],"I can't tell","Who is answering","Who are you to the child?",["Mother, father or guardian","Tutor or instructor","Psychologist or therapist"],
 {"Attention":["Loses track of instructions with several steps.","Leaves tasks half done, even ones they chose.",("Stays with a quiet activity until it's finished.",1)],
  "Movement and impulse":["Gets up when others stay seated.","Answers before the question is over.",("Waits for their turn.",1)],
  "Being with others":["Finds it hard to join a game already under way.","Misses jokes or takes them literally.",("Shares what interests them and asks about others.",1)],
  "Senses and routines":["Is very bothered by noises, labels or textures.","Gets upset when a plan changes without warning.","Repeats the same movement or topic for a long time."],
  "Reading and writing":["Avoids reading aloud.","Swaps or skips letters more than others their age.",("Writes down what they can explain out loud.",1)],
  "Strengths":["Is curious and asks questions.","Is kind when somebody feels bad.","Keeps trying when something is hard."]},
 "In your own words",["What is this child especially good at?","When do you see the most difficulty, and what helps?"]),
"es":("Ficha de observación: en casa y en clase","Para quien conoce a la niña o el niño: familia, tutoría o psicología. Piensa en el último mes. Describe lo que ves; no es un diagnóstico. Usa el código, no el nombre.",
 ["Nunca","A veces","Muchas veces","Casi siempre"],"No puedo opinar","Quién contesta","¿Cuál es tu relación con la niña o el niño?",["Madre, padre o representante","Tutoría o instructor","Psicología o terapia"],
 {"Atención":["Pierde el hilo de las instrucciones con varios pasos.","Deja tareas a medias, incluso las que eligió.",("Sigue en una actividad tranquila hasta terminarla.",1)],
  "Movimiento e impulso":["Se levanta cuando los demás siguen sentados.","Responde antes de que termine la pregunta.",("Espera su turno.",1)],
  "Relación con los demás":["Le cuesta entrar en un juego que ya empezó.","No entiende las bromas o las toma al pie de la letra.",("Comparte lo que le interesa y pregunta por los demás.",1)],
  "Sentidos y rutinas":["Le molestan mucho los ruidos, las etiquetas o las texturas.","Se altera cuando un plan cambia sin aviso.","Repite el mismo movimiento o tema por mucho tiempo."],
  "Lectura y escritura":["Evita leer en voz alta.","Cambia u omite letras más que otros de su edad.",("Escribe lo que puede explicar hablando.",1)],
  "Fortalezas":["Tiene curiosidad y hace preguntas.","Es amable cuando alguien se siente mal.","Sigue intentando cuando algo es difícil."]},
 "Con tus palabras",["¿En qué destaca especialmente?","¿Cuándo ves más dificultad y qué ayuda?"])}


def observation(title, about, words, cant, who_title, who, whos, areas, end_title, ends):
    """The areas are mixed, one sentence of each at a time. "Who are you?" has no numbers, so it isn't added up."""
    def q(p, area):
        p, turned = p if isinstance(p, tuple) else (p, 0)
        x = scale(words, area, p, lowest=0, reverse=bool(turned))[0]
        return {**x, "options": [*words, cant]}
    return dict(title=title, description=about, show_score="never", allow_multiple_attempts=True, blocks=[
        block(who_title, [{"type": "scale", "prompt": who, "options": whos, "correct_answer": {"area": "", "values": {}}}]),
        block(None, [q(sentences[i], area) for i in range(3) for area, sentences in areas.items()]),
        block(end_title, [open_q(p) for p in ends])])


T["observation-form"] = {lang: observation(*x) for lang, x in OBSERVE.items()}

SKILLS = {"en":("Skills practice: words, numbers, order and care","About 15 minutes, for ages 10 to 12. An exercise to talk about strengths, not a measure of intelligence. Use a code if you'd rather not write a name.",[
 ("Words",[("Bird is to nest as bee is to…","hive",["honey","flower","wing"]),("Which word doesn't belong: chair, table, lamp, apple?","apple",["chair","table","lamp"]),("The opposite of “scarce” is…","plentiful",["small","expensive","strange"]),("“He got cold feet” means he…","was afraid to do it",["was cold","ran fast","lost his shoes"])]),
 ("Numbers",[("What comes next? 2, 5, 8, 11, …","14",["12","13","15"]),("What comes next? 1, 2, 4, 8, …","16",["10","12","14"]),("Three pencils cost 60. What do five cost?","100",["90","80","120"]),("Half of a number is 9. What is the number?","18",["4.5","11","27"])]),
 ("Order",[("Ana is taller than Luis. Luis is taller than Eva. Who is shortest?","Eva",["Ana","Luis","You can't know"]),("If all lums are red and this is a lum, then this is…","red",["blue","not a lum","maybe red"]),("Today is Tuesday. What day is it in 10 days?","Friday",["Thursday","Saturday","Wednesday"]),("What do you do first to send a letter?","write it",["post it","put on the stamp","close the envelope"])]),
 ("Care with detail",[("How many letters “a” are in “banana salad”?","5",["3","4","6"]),("Which number is the same as 48173?","48173",["48713","84173","48137"]),("Which pair is different?","bnqd – bnpd",["ttlk – ttlk","rmmn – rmmn","xoxo – xoxo"]),("How many times is there a 7 in 7 17 71 27 70?","5",["4","6","3"])])]),
"es":("Práctica de habilidades: palabras, números, orden y detalle","Unos 15 minutos, de 10 a 12 años. Un ejercicio para conversar sobre fortalezas; no mide la inteligencia. Usa un código si prefieres no poner el nombre.",[
 ("Palabras",[("Pájaro es a nido como abeja es a…","colmena",["miel","flor","ala"]),("¿Cuál no pertenece: silla, mesa, lámpara, manzana?","manzana",["silla","mesa","lámpara"]),("Lo contrario de «escaso» es…","abundante",["pequeño","caro","raro"]),("«Se le hizo agua la boca» significa que…","se le antojó",["tenía sed","se mojó","le dolía"])]),
 ("Números",[("¿Qué sigue? 2, 5, 8, 11, …","14",["12","13","15"]),("¿Qué sigue? 1, 2, 4, 8, …","16",["10","12","14"]),("Tres lápices cuestan 60. ¿Cuánto cuestan cinco?","100",["90","80","120"]),("La mitad de un número es 9. ¿Cuál es el número?","18",["4,5","11","27"])]),
 ("Orden",[("Ana es más alta que Luis. Luis es más alto que Eva. ¿Quién es la persona más baja?","Eva",["Ana","Luis","No se puede saber"]),("Si todos los lumos son rojos y esto es un lumo, entonces esto es…","rojo",["azul","no es un lumo","quizás rojo"]),("Hoy es martes. ¿Qué día será en 10 días?","viernes",["jueves","sábado","miércoles"]),("¿Qué haces primero para enviar una carta?","escribirla",["enviarla","pegar la estampilla","cerrar el sobre"])]),
 ("Atención al detalle",[("¿Cuántas letras «a» hay en «banana salada»?","6",["4","5","7"]),("¿Qué número es igual a 48173?","48173",["48713","84173","48137"]),("¿Qué par es distinto?","bnqd – bnpd",["ttlk – ttlk","rmmn – rmmn","xoxo – xoxo"]),("¿Cuántas veces hay un 7 en 7 17 71 27 70?","5",["4","6","3"])])])}


def skills(title, about, sections):
    """The tag of each question is its skill: that's what gives a score by skill."""
    n, blocks = 0, []
    for name, questions in sections:
        blocks.append(block(name, []))
        for prompt, right, wrong in questions:
            blocks[-1]["questions"].append({**mc(prompt, right, *wrong, at=int("2031130202133120"[n])), "tags": [name]})
            n += 1
    return dict(title=title, description=about, show_score="never", blocks=blocks)


T["skills-practice"] = {lang: skills(*x) for lang, x in SKILLS.items()}

for name, langs in T.items():
    for lang, test in langs.items():
        (OUT / f"{name}-{lang}.json").write_text(json.dumps({"quizbuilder_version": "1", "test": test}, ensure_ascii=False, indent=1) + "\n")
print(f"{len(T)} tests, in two languages")
