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
        
        (needs-reset ?s - student)
    )

    (:functions
        (task-cost ?t - task)
        (time-spent ?t - task)

        (student-capacity ?s - student)
        (student-points-spent ?s - student)
        (sprint-count)

        ;; NOVES FUNCIONS PER CONTROLAR EL TEMPS DEL SPRINT
        (sprint-length)            ;; La llargada màxima permesa (constant)
        (sprint-time-elapsed)      ;; El rellotge del sprint actual (dinàmic)
    )

    ;; --- LÒGICA D'SPRINT ---

    (:action start-sprint
        :parameters ()
        :precondition (not (sprint-active))
        :effect (and 
            (sprint-active)
            (increase (sprint-count) 1)
            (assign (sprint-time-elapsed) 0) ;; <--- NOU: El rellotge del sprint comença a 0
            (forall (?s - student)
                (needs-reset ?s)
            )
        )
    )

    ;; NOU PROCÉS: Fa avançar el rellotge de l'sprint de forma contínua
    (:process sprint-timer
        :parameters ()
        :precondition (sprint-active)
        :effect (increase (sprint-time-elapsed) (* #t 1.0))
    )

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
            (not (needs-reset ?s))
            (not-started ?t)
            (free ?s)
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
            ;; Restricció de capacitat (Story Points)
            (<= (+ (student-points-spent ?s) (task-cost ?t)) (student-capacity ?s))

            ;; NOU: LA REGLA D'OR DEL TEMPS MÀXIM
            ;; El moment de l'sprint en què estem + el que trigarà la tasca no pot superar la llargada del sprint
            (<= (+ (sprint-time-elapsed) (task-cost ?t)) (sprint-length))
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
            ;; Seguretat addicional: No es pot tancar la tasca si ens hem passat del límit
            (<= (sprint-time-elapsed) (sprint-length))
        )
        :effect (and
            (not (executing ?t))
            (completed ?t)
            (free ?s)
            (not (assigned ?t ?s))
        )
    )
)