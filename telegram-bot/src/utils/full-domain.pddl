(define (domain student-sprints-pddlplus)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types 
        task student
    )

    (:predicates
        (not-started ?t - task)
        (executing ?t - task)
        (completed ?t - task)
        (depends-on ?t1 - task ?t2 - task)
        
        (free ?s - student)
        (assigned ?t - task ?s - student)
        (sprint-active)
        
        ;; NOU: Etiqueta per saber qui s'ha de reiniciar la motxilla
        (needs-reset ?s - student)
    )

    (:functions
        (task-cost ?t - task)
        (time-spent ?t - task)

        (student-capacity ?s - student)
        (student-points-spent ?s - student)
        (sprint-count)
    )

    ;; --- LÒGICA D'SPRINT ---

    (:action start-sprint
        :parameters ()
        :precondition (not (sprint-active))
        :effect (and 
            (sprint-active)
            (increase (sprint-count) 1)
            ;; Ara fem un forall lògic (que no falla a l'ENHSP)
            (forall (?s - student)
                (needs-reset ?s)
            )
        )
    )

    ;; NOVA ACCIÓ: Cada estudiant posa la seva motxilla a 0
    (:action reset-capacity
        :parameters (?s - student)
        :precondition (and 
            (sprint-active)
            (needs-reset ?s)
        )
        :effect (and
            (not (needs-reset ?s))
            (assign (student-points-spent ?s) 0)
        )
    )

    (:action end-sprint
        :parameters ()
        :precondition (and 
            (sprint-active)
            (forall (?s - student) (free ?s))
        )
        :effect (not (sprint-active))
    )

    ;; --- LÒGICA DE TASQUES ---

    (:action start-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s)) ;; <--- NOU: Cal haver fet el reset abans d'agafar feina
            (not-started ?t)
            (free ?s)
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
            (<= (+ (student-points-spent ?s) (task-cost ?t)) (student-capacity ?s))
        )
        :effect (and
            (not (not-started ?t))
            (executing ?t)
            (not (free ?s))
            (assigned ?t ?s)
            (assign (time-spent ?t) 0)
            (increase (student-points-spent ?s) (task-cost ?t))
        )
    )

    (:process do-task
        :parameters (?t - task)
        :precondition (executing ?t)
        :effect (increase (time-spent ?t) (* #t 1.0))
    )

    (:action end-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (executing ?t)
            (assigned ?t ?s)
            (>= (time-spent ?t) (task-cost ?t))
        )
        :effect (and
            (not (executing ?t))
            (completed ?t)
            (free ?s)
            (not (assigned ?t ?s))
        )
    )
)