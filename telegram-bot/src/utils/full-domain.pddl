(define (domain student-sprints-discrete)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types 
        task student
    )

    (:predicates
        (not-started ?t - task)
        (completed ?t - task)
        (depends-on ?t1 - task ?t2 - task)
        
        (sprint-active)
        (needs-reset ?s - student)
    )

    (:functions
        (task-cost ?t - task)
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
            (forall (?s - student)
                (needs-reset ?s)
            )
        )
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
            ;; Assegurem que l'sprint estigui inicialitzat per a tothom
            (forall (?s - student) (not (needs-reset ?s)))
        )
        :effect (not (sprint-active))
    )

    ;; --- LÒGICA DE TASQUES (Discreta i directa) ---

    (:action perform-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s))
            (not-started ?t)
            
            ;; Comprovació de dependències
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
            
            ;; Comprovació de capacitat
            (<= (+ (student-points-spent ?s) (task-cost ?t)) (student-capacity ?s))
        )
        :effect (and
            (not (not-started ?t))
            (completed ?t)
            (increase (student-points-spent ?s) (task-cost ?t))
        )
    )
)