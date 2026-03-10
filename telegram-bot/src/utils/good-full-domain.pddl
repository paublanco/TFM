(define (domain student-tasks-pddlplus)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types 
        task student
    )

    (:predicates
        (not-started ?t - task)
        (executing ?t - task)
        (completed ?t - task)
        (depends-on ?t1 - task ?t2 - task)
        
        ;; Predicats per als estudiants
        (free ?s - student)
        (assigned ?t - task ?s - student)
    )

    (:functions
        (task-cost ?t - task)     ;; El cost (que actuarà de durada)
        (time-spent ?t - task)    ;; Temps que porta executant-se
    )

    ;; 1. Començar la tasca (Assignació)
    (:action start-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (not-started ?t)
            (free ?s)  ;; L'estudiant ha d'estar lliure
            ;; Totes les dependències han d'estar completades
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
        )
        :effect (and
            (not (not-started ?t))
            (executing ?t)
            (not (free ?s))        ;; L'estudiant deixa d'estar lliure
            (assigned ?t ?s)       ;; Lliguem la tasca a aquest estudiant
            (assign (time-spent ?t) 0)
        )
    )

    ;; 2. El procés continu que fa avançar la feina
    ;; Fixa't que no cal posar l'estudiant aquí, el temps passa per a la tasca
    (:process do-task
        :parameters (?t - task)
        :precondition (executing ?t)
        :effect (increase (time-spent ?t) (* #t 1.0))
    )

    ;; 3. Acabar la tasca i alliberar l'estudiant
    (:action end-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (executing ?t)
            (assigned ?t ?s)       ;; Només l'estudiant assignat la pot acabar
            (>= (time-spent ?t) (task-cost ?t)) ;; El temps gastat arriba al cost
        )
        :effect (and
            (not (executing ?t))
            (completed ?t)
            (free ?s)              ;; L'estudiant torna a estar disponible
            (not (assigned ?t ?s))
        )
    )
)