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

        ;; Nou predicat per saber si l'sprint està en marxa
        (sprint-active)
    )

    (:functions
        (task-cost ?t - task)
        (time-spent ?t - task)

        ;; Noves funcions per gestionar els Sprints
        (sprint-duration)          ;; Durada fixa màxima de l'sprint
        (sprint-time-elapsed)      ;; Rellotge intern del sprint actual
        (sprint-count)             ;; Comptador d'sprints totals
    )

    ;; --- LÒGICA D'SPRINT ---

    (:action start-sprint
        :parameters ()
        :precondition (not (sprint-active))
        :effect (and 
            (sprint-active)
            (assign (sprint-time-elapsed) 0) ;; Reiniciem el rellotge de l'sprint
            (increase (sprint-count) 1)      ;; Sumem 1 al total d'sprints
        )
    )

    (:action end-sprint
        :parameters ()
        :precondition (and 
            (sprint-active)
            ;; Per tancar un sprint, cap estudiant pot estar a mitges amb una tasca
            (forall (?s - student) (free ?s))
        )
        :effect (not (sprint-active))
    )

    ;; Aquest procés fa avançar el rellotge global de l'sprint mentre estigui obert
    (:process sprint-timer
        :parameters ()
        :precondition (sprint-active)
        :effect (increase (sprint-time-elapsed) (* #t 1.0))
    )

    ;; --- LÒGICA DE TASQUES ---

    (:action start-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (sprint-active)     ;; Només es pot treballar dins d'un sprint
            (not-started ?t)
            (free ?s)
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
            ;; LA REGLA D'OR: El temps ja gastat d'sprint + el que costa la tasca 
            ;; no pot superar la durada total de l'sprint.
            (<= (+ (sprint-time-elapsed) (task-cost ?t)) (sprint-duration))
        )
        :effect (and
            (not (not-started ?t))
            (executing ?t)
            (not (free ?s))
            (assigned ?t ?s)
            (assign (time-spent ?t) 0)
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